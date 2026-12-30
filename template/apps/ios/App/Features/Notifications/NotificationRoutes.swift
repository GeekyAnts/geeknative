/// Maps a notification tap onto the starter screens. Chat adds its own routes here.
enum NotificationRoutes {
    static func path(for route: String?, routeParams: [String: String] = [:]) -> [Route] {
        _ = routeParams
        return route == "settings" ? [.settings] : []
    }
}
