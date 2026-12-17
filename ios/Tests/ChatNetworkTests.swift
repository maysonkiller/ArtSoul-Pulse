#if PULSE_CONNECTED
import Foundation
import XCTest
@testable import Pulse

final class ChatNetworkTests: XCTestCase {
    private func body(_ value: String) -> Data { Data("{\"ip\":\"\(value)\"}".utf8) }

    private func reject(_ data: Data) {
        XCTAssertThrowsError(try ChatNetwork.parse(data)) { error in
            guard case ChatFailure.invalid = error else { return XCTFail("Unexpected network error") }
        }
    }

    func testExactJSONShapeAndSize() throws {
        let valid = Data(" \r\n{ \"ip\"\t: \"8.8.8.8\" } \n".utf8)
        let exact = valid + Data(repeating: 32, count: 256 - valid.count)
        XCTAssertEqual(try ChatNetwork.parse(exact), "8.8.8.8")
        reject(exact + Data([32]))
        for text in [
            "", "{}", "[]", #"{"ip":null}"#, #"{"ip":"8.8.8.8","ip":"8.8.8.8"}"#,
            #"{"ip":"8.8.8.8","extra":0}"#, #"{"ip":"8.8.8.8"}{}"#,
            #"{"ip":"8\u002e8.8.8"}"#, #"{"IP":"8.8.8.8"}"#
        ] { reject(Data(text.utf8)) }
        for extra in [UInt8(0), 11, 12, 255] { reject(valid + Data([extra])) }
    }

    func testPublicV4AndExcludedRanges() throws {
        for ip in ["8.8.8.8", "100.63.255.255", "100.128.0.1", "172.15.0.1", "172.32.0.1"] {
            XCTAssertEqual(try ChatNetwork.parse(body(ip)), ip)
        }
        for ip in [
            " 8.8.8.8", "8.8.8.8\n", "8.8.8.8:80", "8.8.8", "08.8.8.8", "8..8.8", "256.0.0.1",
            "0.0.0.0", "10.1.1.1", "127.0.0.1", "100.64.1.1", "100.127.255.255", "169.254.1.1",
            "172.16.0.1", "172.31.0.1", "192.0.0.1", "192.168.1.1", "192.0.2.1", "192.88.99.1",
            "198.18.1.1", "198.19.1.1", "198.51.100.1", "203.0.113.1", "224.0.0.1", "255.255.255.255"
        ] { reject(body(ip)) }
    }

    func testNativeGlobalIPv6Only() throws {
        for ip in ["2606:4700:abcd::1", "2606:4700:ABCD:0000:0000:0000:0000:0001",
                   "2606::", "2001:200::1", "3fff:1000::1"] {
            XCTAssertEqual(try ChatNetwork.parse(body(ip)), ip)
        }
        for ip in [
            "::", "::1", "::ffff:808:808", "::ffff:8.8.8.8", "2606::8.8.8.8", "64:ff9b::1",
            "fc00::1", "fe80::1", "ff02::1", "2001::1", "2001:1ff::1", "2001:DB8::1", "2002::1",
            "3ffe::1", "3fff:fff::1", "4000::1", "2606::0::1", "2606:1", "2606::1%scope",
            "[2606::1]", "2606:::1", "2606:12345::1", "2606:1:2:3:4:5:6:7:8", "2606::1:2:3:4:5:6:7"
        ] { reject(body(ip)) }
    }
}
#endif
