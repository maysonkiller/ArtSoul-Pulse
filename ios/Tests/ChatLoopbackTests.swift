#if PULSE_CONNECTED
import Network
import XCTest
@testable import Pulse

final class ChatLoopbackTests: XCTestCase {
    private let host = "urn:uuid:" + UUID().uuidString.lowercased()

    @MainActor
    func testOnlyBoundHostPortAndOneBoundedGetAreAccepted() {
        let target = "/auth/callback?state=test&code=sample"
        let start = "GET \(target) HTTP/1.1\r\n"
        let authority = "Host: 127.0.0.1:23456\r\n"
        let valid = start + authority + "\r\n"
        func parse(_ line: String) -> String? {
            ChatLoopback.target(Data(line.utf8), port: 23456)
        }
        XCTAssertEqual(parse(valid), target)
        XCTAssertEqual(parse(start + "hOsT:\t127.0.0.1:23456\r\nAccept: */*\r\n\r\n"), target)
        for invalid in [
            valid.replacingOccurrences(of: "GET ", with: "POST "),
            valid.replacingOccurrences(of: "/auth/callback", with: "/callback"),
            valid.replacingOccurrences(of: "127.0.0.1", with: "localhost"),
            valid.replacingOccurrences(of: "23456", with: "23457"),
            valid.replacingOccurrences(of: "HTTP/1.1", with: "HTTP/1.0"),
            start + "\r\n", start + authority + authority + "\r\n",
            start + authority + " Host: other\r\n\r\n",
            start + authority + "Transfer-Encoding: chunked\r\n\r\n",
            start + authority + "Content-Length: 4\r\n\r\ntest",
            start + authority + "X: " + String(repeating: "a", count: 16_384) + "\r\n\r\n",
            start + authority + String(repeating: "X: 1\r\n", count: 64) + "\r\n",
            start + authority, valid + valid
        ] { XCTAssertNil(parse(invalid)) }
    }

    @MainActor
    func testCancellationReleasesListenerForNextSignIn() async {
        let loopback = ChatLoopback()
        var opened = 0
        for _ in 0..<2 {
            let timeout = Task {
                try await Task.sleep(for: .seconds(6))
                loopback.cancel()
            }
            defer { timeout.cancel() }
            do {
                _ = try await loopback.receive(host: host, client: nil) { _ in
                    opened += 1
                    loopback.cancel()
                    loopback.cancel()
                }
                XCTFail("Cancelled sign-in produced a grant.")
            } catch is CancellationError {} catch { XCTFail("Unexpected listener error.") }
        }
        XCTAssertEqual(opened, 2)
    }

    @MainActor
    func testCancelledTaskDoesNotPresentBrowser() async {
        let loopback = ChatLoopback()
        let signIn = Task { @MainActor in
            try await loopback.receive(host: host, client: nil) { _ in
                XCTFail("Cancelled task started a new browser session.")
                loopback.cancel()
            }
        }
        signIn.cancel()
        do {
            _ = try await signIn.value
            XCTFail("Cancelled task produced a grant.")
        } catch is CancellationError {} catch { XCTFail("Unexpected listener error.") }
    }

    @MainActor
    func testBrowserReturnOverIPv4Loopback() async throws {
        // Simulate the redirect on the device. Never navigate to the authorization URL.
        let loopback = ChatLoopback()
        var peer: NWConnection?
        let timeout = Task {
            try await Task.sleep(for: .seconds(6))
            loopback.cancel()
        }
        defer { timeout.cancel(); peer?.cancel() }
        let grant = try await loopback.receive(host: host, client: nil) { url in
            let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
            guard let state = query?.first(where: { $0.name == "state" })?.value,
                  let redirect = query?.first(where: { $0.name == "redirect_uri" })?.value,
                  let callback = URL(string: redirect), callback.host == "127.0.0.1",
                  callback.scheme == "http", callback.path == "/auth/callback",
                  let port = callback.port, let number = UInt16(exactly: port),
                  let endpoint = NWEndpoint.Port(rawValue: number), endpoint != .any else {
                XCTFail("Missing bound callback.")
                loopback.cancel()
                return
            }
            let socket = NWConnection(host: .ipv4(.loopback), port: endpoint, using: .tcp)
            peer = socket
            socket.start(queue: .main)
            let request = "GET /auth/callback?state=\(state)&client_id=oaiapp_demo&code=sample HTTP/1.1\r\n" +
                "Host: 127.0.0.1:\(port)\r\n\r\n"
            socket.send(content: Data(request.utf8), completion: .contentProcessed { _ in })
        }
        XCTAssertEqual(grant.code, "sample")
        XCTAssertEqual(grant.client, "oaiapp_demo")
    }
}
#endif
