import CryptoKit
import Foundation
import Security

/// One non-syncing signing key per destination. A signature links a receipt to
/// a paired installation. It is not an Apple device or app attestation.
struct AlarmReceipt {
    let delivery: AlarmDelivery
    private let signingKey: P256.Signing.PrivateKey

    private static func query(_ host: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: (Bundle.main.bundleIdentifier ?? "pulse") + ".alarm-receipts.v1",
         kSecAttrAccount as String: host,
         kSecAttrSynchronizable as String: false]
    }

    private enum Failure: Error { case keyUnavailable }

    init(delivery: AlarmDelivery, signingKey: P256.Signing.PrivateKey) {
        self.delivery = delivery
        self.signingKey = signingKey
    }

    /// The public fingerprint must be visible in the native consent sheet.
    /// Create a new key only in memory until the user agrees to send.
    static func prepare(_ delivery: AlarmDelivery) throws -> AlarmReceipt {
        var query = Self.query(delivery.offer.host)
        query[kSecReturnData as String] = true
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecItemNotFound {
            return AlarmReceipt(delivery: delivery, signingKey: P256.Signing.PrivateKey())
        }
        guard status == errSecSuccess, let bytes = item as? Data else { throw Failure.keyUnavailable }
        return try AlarmReceipt(delivery: delivery, signingKey: P256.Signing.PrivateKey(rawRepresentation: bytes))
    }

    func keepKey() throws {
        var attributes = Self.query(delivery.offer.host)
        attributes[kSecValueData as String] = signingKey.rawRepresentation
        attributes[kSecAttrAccessible as String] = kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly
        let status = SecItemAdd(attributes as CFDictionary, nil)
        if status == errSecSuccess { return }
        // Never replace a key, including on concurrent first use.
        guard status == errSecDuplicateItem,
              try Self.prepare(delivery).publicBytes == publicBytes else { throw Failure.keyUnavailable }
    }

    private var publicBytes: Data { signingKey.publicKey.x963Representation }
    private static func hex<S: Sequence>(_ bytes: S) -> String where S.Element == UInt8 {
        bytes.map { String(format: "%02x", $0) }.joined()
    }

    var fingerprint: String { Self.hex(SHA256.hash(data: publicBytes).prefix(4)) }

    /// Require a fresh read of AlarmKit even if scheduleOnce already reported
    /// success. Never include a native alarm identifier, account or credential.
    func callback(for request: PulseAlarmRequest, result: PulseAlarmRequest.Result,
                  records: [PulseAlarmRecord]?, now: Date = Date()) throws -> URL? {
        guard result == .scheduled, delivery.accepts(request, now: now),
              request.current(now: now), let records,
              records.contains(where: { $0.date == request.date }) else { return nil }
        let offer = delivery.offer
        let offset = request.zone.secondsFromGMT(for: request.date) / 60
        let checked = Int64(now.timeIntervalSince1970 * 1000)
        let proof = [offer.ticket, String(request.at), String(offset), String(checked), Self.hex(publicBytes)]
        let message = (["v1", offer.host] + proof).joined(separator: "|")
        let signature = try signingKey.signature(for: Data(message.utf8))
        let fragment = (proof + [Self.hex(signature.rawRepresentation)]).joined(separator: ".")
        return URL(string: "https://" + offer.host + "/#pulse-receipt=" + fragment)
    }
}
