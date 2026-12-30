import XCTest

final class NotificationsUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    @MainActor
    func testBannerShowsTitleAndBodyAndDismissHidesIt() {
        XCTContext.runActivity(named: "AC-notifications-8: The banner shows the row title and body, and dismiss hides it") { _ in
            let app = XCUIApplication()
            app.launchArguments.append("-showNotificationBanner")
            app.launch()

            let banner = app.descendants(matching: .any)["notifications.banner"]
            XCTAssertTrue(banner.waitForExistence(timeout: 5))
            XCTAssertTrue(app.staticTexts["Banner title"].exists)
            XCTAssertTrue(app.staticTexts["Banner body"].exists)

            app.buttons["notifications.bannerDismiss"].tap()
            XCTAssertFalse(banner.waitForExistence(timeout: 2))
        }
    }
}
