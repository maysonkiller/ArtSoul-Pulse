import Foundation
import XCTest
@testable import Pulse
#if canImport(CryptoKit)
import CryptoKit
#endif

final class AlarmReceiptTests: XCTestCase {
    let host = "pulse.test-123.chatgpt.site"
    let ticket = "ba8517b1-b0de-4d81-a819-9d79dbf82ca9"
    let alarmID = "7bc2fd26-f00a-4736-88ea-0014146c8c0d"
    let at: Int64 = 1_800_000_000_000

    func incoming(host: String? = nil, ticket: String? = nil, at: Int64? = nil) -> String {
        "artsoulpulse://verify?host=\(host ?? self.host)&ticket=\(ticket ?? self.ticket)&at=\(at ?? self.at)"
    }

    func request(ticket: String? = nil, at: Int64? = nil) throws -> PulseAlarmRequest {
        try XCTUnwrap(PulseAlarmRequest(body: [
            "id": alarmID, "at": NSNumber(value: at ?? self.at), "ticket": ticket ?? self.ticket
        ] as [String: Any]))
    }

    func testCanonicalTicketAndPreview() throws {
        let input = incoming()
        let offer = try XCTUnwrap(AlarmTicket(raw: input))
        let draft = try XCTUnwrap(LaunchDraft(url: XCTUnwrap(URL(string: input))))
        XCTAssertEqual(draft, .verify(offer))
        let before = offer.date.addingTimeInterval(-90)
        let detail = try XCTUnwrap(draft.detail(received: before, now: before))
        XCTAssertEqual(Set(detail.keys), ["host", "ticket", "at", "received"])
        XCTAssertEqual(detail["host"] as? String, host)
        XCTAssertEqual(detail["ticket"] as? String, ticket)
        XCTAssertEqual(detail["at"] as? Int64, at)
        XCTAssertNil(draft.detail(received: offer.date, now: offer.date))
        XCTAssertNotNil(AlarmTicket(raw: incoming(host: "a.b.chatgpt.site")))
        let longest = String(repeating: "a", count: 63)
        XCTAssertNotNil(AlarmTicket(raw: incoming(host: longest + "." + longest + ".chatgpt.site")))
    }

    func testNoncanonicalOrOpenRedirectTicketIsRejected() {
        let invalid = [
            "a.chatgpt.site", "a.b.c.chatgpt.site", "a.b.chatgpt.site.evil.org", "a.b.chatgpt.site.",
            "evil.invalid@a.b.chatgpt.site", "a.b.chatgpt.site@evil.invalid", "a.b.chatgpt.site:443",
            "a.b.chatgpt.site/", "a.b.chatgpt.site#fragment", "a.b.chatgpt.site?x", "a%2eb.chatgpt.site",
            "a..chatgpt.site", ".b.chatgpt.site", "-a.b.chatgpt.site", "a.b-.chatgpt.site",
            "ñ.b.chatgpt.site", "a.B.chatgpt.site", "a_b.x.chatgpt.site", "a.b\n.chatgpt.site",
            String(repeating: "a", count: 64) + ".b.chatgpt.site"
        ]
        for value in invalid { XCTAssertNil(AlarmTicket(raw: incoming(host: value)), value) }
        let malformed = [
            incoming() + "&extra=1", incoming() + "#status=scheduled", incoming() + "&at=1800000000000",
            incoming(ticket: ticket.uppercased()), incoming(ticket: "123"), incoming(ticket: ticket + "%00"),
            incoming(ticket: ticket.replacingOccurrences(of: "-4d81", with: "-1d81")),
            incoming(ticket: ticket.replacingOccurrences(of: "-a819", with: "-0819")),
            incoming(at: at + 1), incoming(at: -at), incoming(at: 0), incoming(at: 60_000),
            incoming().replacingOccurrences(of: "verify?", with: "verify/?"),
            incoming().replacingOccurrences(of: "verify?", with: "user@verify?"),
            incoming().replacingOccurrences(of: "at=", with: "at=0")
        ]
        for value in malformed { XCTAssertNil(AlarmTicket(raw: value), value) }
    }

    func testBoundToRequestTimeAndLifetime() throws {
        let offer = try XCTUnwrap(AlarmTicket(raw: incoming()))
        let received = offer.date.addingTimeInterval(-3600)
        let approval = AlarmDelivery(offer, received: received)
        let valid = try request()
        XCTAssertTrue(approval.accepts(valid, now: received.addingTimeInterval(599)))
        XCTAssertFalse(approval.accepts(valid, now: received.addingTimeInterval(600)))
        XCTAssertFalse(approval.accepts(valid, now: received.addingTimeInterval(-1)))
        XCTAssertFalse(approval.accepts(valid, now: received, instant: approval.deadline))
        XCTAssertFalse(approval.accepts(try request(ticket: alarmID), now: received))
        XCTAssertFalse(approval.accepts(try request(at: at + 60_000), now: received))
        XCTAssertNil(PulseAlarmRequest(body: ["id": alarmID, "at": at, "ticket": ticket, "host": host] as [String: Any]))
        XCTAssertNil(PulseAlarmRequest(body: ["id": alarmID, "at": at, "ticket": ""] as [String: Any]))
        let local = try XCTUnwrap(PulseAlarmRequest(body: ["id": alarmID, "at": at] as [String: Any]))
        XCTAssertFalse(approval.accepts(local, now: received))
    }

    #if canImport(CryptoKit)
    func testReceiptAuthenticatesTheExactInstantHostAndKeyAfterRecheck() throws {
        let now = Date()
        let target = (Int64(now.timeIntervalSince1970) / 60 + 20) * 60_000
        let offer = try XCTUnwrap(AlarmTicket(raw: incoming(at: target)))
        let check = AlarmDelivery(offer, received: now)
        let privateKey = P256.Signing.PrivateKey()
        let receipt = AlarmReceipt(delivery: check, signingKey: privateKey)
        let alarm = try request(at: target)
        let saved = PulseAlarmRecord(id: UUID(), date: offer.date)
        let records = [saved]
        for failure: PulseAlarmRequest.Result in [.failed, .stale, .denied, .cancelled] {
            XCTAssertNil(try receipt.callback(for: alarm, result: failure, records: records, now: now))
        }
        let shifted = PulseAlarmRecord(id: saved.id, date: offer.date.addingTimeInterval(60))
        XCTAssertNil(try receipt.callback(for: alarm, result: .scheduled, records: nil, now: now))
        XCTAssertNil(try receipt.callback(for: alarm, result: .scheduled, records: [shifted], now: now))
        XCTAssertNil(try receipt.callback(for: alarm, result: .scheduled, records: records, now: now.addingTimeInterval(600)))
        let other = try request(ticket: alarmID, at: target)
        XCTAssertNil(try receipt.callback(for: other, result: .scheduled, records: records, now: now))

        let callback = try XCTUnwrap(receipt.callback(for: alarm, result: .scheduled, records: records, now: now))
        let hex: (Data) -> String = { $0.map { String(format: "%02x", $0) }.joined() }
        let publicBytes = privateKey.publicKey.x963Representation
        XCTAssertEqual(receipt.fingerprint, String(hex(Data(SHA256.hash(data: publicBytes))).prefix(8)))
        let offset = TimeZone.current.secondsFromGMT(for: offer.date) / 60
        let checked = Int64(now.timeIntervalSince1970 * 1000)
        let fields = [ticket, String(target), String(offset), String(checked), hex(publicBytes)]
        let prefix = "https://" + host + "/#pulse-receipt=" + fields.joined(separator: ".") + "."
        let url = callback.absoluteString
        XCTAssertTrue(url.hasPrefix(prefix))
        let signature = String(url.dropFirst(prefix.count))
        guard signature.utf8.count == 128 else { return XCTFail("Expected 64-byte signature") }
        let bytes = try stride(from: 0, to: 128, by: 2).map {
            try XCTUnwrap(UInt8(signature.dropFirst($0).prefix(2), radix: 16))
        }
        let signed = try P256.Signing.ECDSASignature(rawRepresentation: Data(bytes))
        let text = (["v1", host] + fields).joined(separator: "|")
        XCTAssertTrue(privateKey.publicKey.isValidSignature(signed, for: Data(text.utf8)))
        XCTAssertFalse(privateKey.publicKey.isValidSignature(signed, for: Data((text + "|").utf8)))
        XCTAssertFalse(url.lowercased().contains(saved.id.uuidString.lowercased()))
        XCTAssertFalse(url.contains(alarmID))
    }
    #endif
}
