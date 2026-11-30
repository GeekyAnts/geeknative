import Testing
@testable import App

@Suite("Shared logic")
struct LogicTests {
    @Test("formatGreeting includes the name")
    func greetsByName() {
        #expect(formatGreeting(name: "Ada") == "Hello, Ada")
    }
}
