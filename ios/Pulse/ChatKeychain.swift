#if PULSE_CONNECTED
import Foundation
import Security

/// One non-synchronizing, passcode-protected record. Session credentials stay in memory.
enum ChatKeychain {
    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: (Bundle.main.bundleIdentifier ?? "pulse") + ".chatgpt",
         kSecAttrAccount as String: "registrations-v1",
         kSecAttrSynchronizable as String: false]
    }

    static func load(create: Bool) throws -> ChatRegistry {
        var search = query
        search[kSecReturnData as String] = true
        var item: CFTypeRef?
        let status = SecItemCopyMatching(search as CFDictionary, &item)
        if status == errSecItemNotFound {
            let first = ChatRegistry()
            if create { try save(first) }
            return first
        }
        guard status == errSecSuccess, let data = item as? Data,
              let registry = try? JSONDecoder().decode(ChatRegistry.self, from: data)
        else { throw ChatFailure.storage }
        return registry
    }

    static func save(_ registry: ChatRegistry) throws {
        let value: [String: Any] = [
            kSecValueData as String: try JSONEncoder().encode(registry),
            kSecAttrAccessible as String: kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly
        ]
        let status = SecItemUpdate(query as CFDictionary, value as CFDictionary)
        if status == errSecSuccess { return }
        guard status == errSecItemNotFound,
              SecItemAdd(query.merging(value) { _, rhs in rhs } as CFDictionary, nil) == errSecSuccess
        else { throw ChatFailure.storage }
    }
}
#endif
