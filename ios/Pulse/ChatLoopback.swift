#if PULSE_CONNECTED
import Foundation
import Network

/// One short-lived browser callback. Never serves Pulse assets or listens on the LAN.
@MainActor
final class ChatLoopback {
    private typealias Grant = (attempt: ChatAuthorization, code: String, client: String)
    private var completion: CheckedContinuation<Grant, Error>?
    private var listener: NWListener?
    private var attempt: ChatAuthorization?
    private var deadline = ContinuousClock.Instant.now
    private var timer: Task<Void, Never>?
    private var peers: [NWConnection] = []
    private static let headerLimit = 16_384
    private static let separator = Data("\r\n\r\n".utf8)

    func receive(host: String, client: String?, reconsent: Bool = false, open: @escaping (URL) -> Void) async throws
        -> (attempt: ChatAuthorization, code: String, client: String) {
        try Task.checkCancellation()
        guard listener == nil else { throw ChatFailure.invalid }
        let parameters = NWParameters.tcp
        parameters.requiredInterfaceType = .loopback
        parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .any)
        let socket = try NWListener(using: parameters)
        listener = socket
        deadline = .now + .seconds(600)
        let grant = try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Grant, Error>) in
                completion = continuation
                socket.stateUpdateHandler = { [weak self, weak socket] state in
                    Task { @MainActor in
                        guard let self, let socket, self.listener === socket else { return }
                        switch state {
                        case .ready:
                            guard self.attempt == nil else { return }
                            do {
                                guard let port = socket.port, port != .any, .now < self.deadline else {
                                    throw ChatFailure.invalid
                                }
                                let attempt = try ChatAuthorization(host: host, client: client,
                                                                    port: port.rawValue, reconsent: reconsent)
                                self.attempt = attempt
                                open(attempt.url)
                            } catch { self.finish(.failure(error)) }
                        case .failed, .cancelled: self.finish(.failure(ChatFailure.invalid))
                        default: break
                        }
                    }
                }
                socket.newConnectionHandler = { [weak self, weak socket] peer in
                    Task { @MainActor in
                        guard let self, let socket, self.listener === socket, self.attempt != nil,
                              self.peers.count < 4, .now < self.deadline else { peer.cancel(); return }
                        self.peers.append(peer)
                        peer.start(queue: .main)
                        self.read(peer, prefix: Data())
                        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self, weak peer] in
                            guard let peer else { return }
                            self?.peers.removeAll { $0 === peer }
                            peer.cancel()
                        }
                    }
                }
                timer = Task { [weak self, weak socket, deadline] in
                    do { try await Task.sleep(until: deadline, clock: .continuous) }
                    catch { return }
                    guard let self, let socket, self.listener === socket else { return }
                    self.finish(.failure(ChatFailure.invalid))
                }
                socket.start(queue: .main)
            }
        } onCancel: { [weak self, weak socket] in
            Task { @MainActor in
                guard let self, let socket, self.listener === socket else { return }
                self.cancel()
            }
        }
        try Task.checkCancellation()
        return grant
    }

    func cancel() { finish(.failure(CancellationError())) }

    private func finish(_ result: Result<Grant, Error>) {
        guard let continuation = completion else { return }
        completion = nil
        timer?.cancel()
        timer = nil
        listener?.cancel()
        listener = nil
        attempt = nil
        peers.forEach { $0.cancel() }
        peers.removeAll()
        continuation.resume(with: result)
    }

    private func read(_ peer: NWConnection, prefix: Data) {
        peer.receive(minimumIncompleteLength: 1, maximumLength: Self.headerLimit - prefix.count) {
            [weak self, weak peer] data, _, ended, error in
            Task { @MainActor in
                guard let self, let peer, self.peers.contains(where: { $0 === peer }) else { return }
                guard error == nil, let data, !data.isEmpty, .now < self.deadline,
                      let port = self.listener?.port, let attempt = self.attempt else {
                    self.reply(peer, accepted: false)
                    return
                }
                let request = prefix + data
                if !ended, request.count < Self.headerLimit, request.range(of: Self.separator) == nil {
                    self.read(peer, prefix: request)
                    return
                }
                guard let target = Self.target(request, port: port.rawValue) else {
                    self.reply(peer, accepted: false)
                    return
                }
                do {
                    let grant = try attempt.callback(target)
                    self.reply(peer, accepted: true)
                    self.finish(.success((attempt, grant.code, grant.client)))
                } catch ChatFailure.invalid {
                    // Unrelated traffic, including requests with a different state.
                    self.reply(peer, accepted: false)
                } catch {
                    self.reply(peer, accepted: false)
                    self.finish(.failure(error))
                }
            }
        }
    }

    /// Accept a single origin-form request, without a body or pipelining.
    static func target(_ request: Data, port: UInt16) -> String? {
        guard request.count <= headerLimit, let end = request.range(of: separator), end.upperBound == request.endIndex,
              let head = String(data: request[..<end.lowerBound], encoding: .ascii) else { return nil }
        let lines = head.components(separatedBy: "\r\n")
        guard lines.count <= 65, let start = lines.first, start.utf8.count <= 8192,
              start.utf8.allSatisfy({ (32...126).contains($0) }) else { return nil }
        let parts = start.components(separatedBy: " ")
        guard parts.count == 3, parts[0] == "GET", parts[1].hasPrefix("/auth/callback?"),
              parts[2] == "HTTP/1.1" else { return nil }
        var host: String?
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":"), colon != line.startIndex,
                  line[..<colon].allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" }),
                  line.utf8.allSatisfy({ $0 == 9 || (32...126).contains($0) }) else { return nil }
            switch line[..<colon].lowercased() {
            case "host":
                guard host == nil else { return nil }
                host = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
            case "transfer-encoding", "content-length": return nil
            default: break
            }
        }
        return host == "127.0.0.1:\(port)" ? parts[1] : nil
    }

    private func reply(_ peer: NWConnection, accepted: Bool) {
        peers.removeAll { $0 === peer }
        let status = accepted ? "200 OK" : "400 Bad Request"
        let message = PulseLanguage.current == .russian ? "Проверьте вход в Pulse." : "Check sign-in in Pulse."
        let response = "HTTP/1.1 \(status)\r\nContent-Type: text/plain; charset=utf-8\r\n" +
            "Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\n" +
            "Content-Security-Policy: default-src 'none'; frame-ancestors 'none'\r\n" +
            "Connection: close\r\nContent-Length: \(message.utf8.count)\r\n\r\n\(message)"
        peer.send(content: Data(response.utf8), completion: .contentProcessed { _ in peer.cancel() })
    }
}
#endif
