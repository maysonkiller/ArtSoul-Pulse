#if PULSE_CONNECTED
import Foundation
#if canImport(Darwin)
import Darwin
#else
import Glibc
#endif

/// Numeric literals only. Never resolve a name supplied by the network check.
enum ChatNetwork {
    // A JSON decoder alone would accept duplicate fields. Allow only JSON whitespace.
    private static let result = try? NSRegularExpression(
        pattern: #"\A[ \t\r\n]*\{[ \t\r\n]*"ip"[ \t\r\n]*:[ \t\r\n]*"([0-9a-fA-F.:]{2,39})"[ \t\r\n]*\}[ \t\r\n]*\z"#)

    static func parse(_ data: Data) throws -> String {
        guard data.count <= 256, let text = String(data: data, encoding: .ascii),
              let match = result?.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
              let range = Range(match.range(at: 1), in: text) else { throw ChatFailure.invalid }
        let address = String(text[range])
        guard address.contains(":") ? publicV6(address) : publicV4(address) else { throw ChatFailure.invalid }
        return address
    }

    private static func publicV4(_ address: String) -> Bool {
        let parts = address.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 4 else { return false }
        var octets: [UInt8] = []
        for part in parts {
            guard let value = UInt8(part), String(value) == part else { return false }
            octets.append(value)
        }
        switch (octets[0], octets[1], octets[2]) {
        case (0, _, _), (10, _, _), (127, _, _), (224..., _, _),
             (100, 64...127, _), (169, 254, _), (172, 16...31, _),
             (192, 168, _), (192, 0, 0), (192, 0, 2), (192, 88, 99),
             (198, 18...19, _), (198, 51, 100), (203, 0, 113): return false
        default: return true
        }
    }

    private static func publicV6(_ address: String) -> Bool {
        var bytes = [UInt8](repeating: 0, count: 16)
        guard !address.contains("."), inet_pton(AF_INET6, address, &bytes) == 1 else { return false }
        let first = Int(bytes[0]) << 8 | Int(bytes[1])
        let second = Int(bytes[2]) << 8 | Int(bytes[3])
        // Global unicast, excluding special-use, tunnel and documentation prefixes.
        return (0x2000..<0x4000).contains(first) && first != 0x2002 && first != 0x3ffe &&
            !(first == 0x2001 && (second < 0x200 || second == 0xdb8)) &&
            !(first == 0x3fff && second < 0x1000)
    }
}
#endif
