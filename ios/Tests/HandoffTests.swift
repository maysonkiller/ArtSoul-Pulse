import Foundation
import XCTest
@testable import Pulse

final class HandoffTests: XCTestCase {
    func testOneRecipient() throws {
        for (text, recipient) in [
            ("tel:+12025550123", "+12025550123"),
            ("sms:2025550123", "2025550123"),
            ("mailto:person+tag@example.org", "person+tag@example.org"),
            ("mailto:person%40example.org", "person@example.org"),
            ("https://example.org/form", "example.org"),
            ("https://music.youtube.com/search?q=Jazz", "music.youtube.com"),
            ("https://www.youtube.com/results?search_query=Jazz", "www.youtube.com"),
            ("https://x.com/intent/post?text=Hello", "x.com"),
            ("https://maps.apple.com/?q=Lisbon", "maps.apple.com"),
            ("https://music.apple.com/search?term=Jazz", "music.apple.com"),
            ("https://maps.apple.com/?daddr=Lisbon", "maps.apple.com"),
            ("https://podcasts.apple.com/search?term=Jazz", "podcasts.apple.com"),
            ("https://ru.wikipedia.org/w/index.php?search=Jazz", "ru.wikipedia.org"),
            ("https://en.wikipedia.org/w/index.php?search=Jazz", "en.wikipedia.org"),
            ("https://www.google.com/search?q=weather%20London", "www.google.com"),
            ("https://translate.google.com/?sl=auto&tl=en&text=Jazz%20%26%20rock&op=translate", "translate.google.com"),
            ("https://www.google.com/search?q=%D0%BF%D0%BE%D0%B3%D0%BE%D0%B4%D0%B0%20Lisbon", "www.google.com"),
            ("https://t.me/Example_News", "t.me")
        ] {
            let url = try XCTUnwrap(URL(string: text))
            XCTAssertEqual(Handoff(url)?.recipient, recipient, text)
        }
    }

    func testRejectsExtraInstructionsAndPrivateSchemes() {
        for text in [
            "sms:+12025550123?body=Message", "sms:+12025550123&body=Message",
            "sms:+12025550123,+12025550124", "tel:1234", "tel:+12025550123,2", "tel:*123%23",
            "mailto:person@example.org?cc=other@example.org",
            "mailto:person%40example.org%0D%0ABcc%3Aother%40example.org",
            "mailto:user@internal.local", "mailto:a..b@example.org", "mailto:x@y@z.org",
            "shortcuts://run-shortcut?name=Pulse%20Contact", "file:///private", "javascript:void(0)",
            "http://example.org", "https://127.0.0.1/", "https://localhost/", "https://user@example.org/",
            "https://example.org/?q=123", "https://example.org/#123", "https://x.com/settings?text=123",
            "https://x.com/intent/post?text=123&more=1", "https://music.youtube.com/search?term=Jazz",
            "https://maps.apple.com/?daddr=Lisbon&q=Rome", "https://maps.apple.com/?daddr=",
            "https://podcasts.apple.com/search?q=x", "https://ru.wikipedia.org/w/index.php?action=edit",
            "https://translate.google.com/?sl=auto&tl=fr&text=Jazz&op=translate",
            "https://translate.google.com/?sl=auto&tl=en&text=Jazz&op=translate&text=extra",
            "https://translate.google.com/?text=Jazz", "https://www.google.com/search?q=arbitrary",
            "https://en.wikipedia.org/w/index.php?action=edit", "https://www.google.com/search?q=weather%20",
            "https://t.me/share", "https://t.me/LoGin", "https://t.me/Example_News?start=123",
            "https://t.me/Example_News/123", "https://t.me/%73hare",
            "https://example.org:8080/", "https://xn--1xa.example.org/", "https://[::1]/"
        ] {
            XCTAssertNil(URL(string: text).flatMap(Handoff.init), text)
        }
    }
}
