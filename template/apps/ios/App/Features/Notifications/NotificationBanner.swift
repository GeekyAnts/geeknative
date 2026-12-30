import Foundation
import SwiftUI

/// In-app banner for a due row while the app is on screen.
struct NotificationBanner: View {
    let notification: AppNotification
    var onOpen: () -> Void
    var onDismiss: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        HStack(alignment: .top, spacing: AppSpacing.md) {
            Button(action: onOpen) {
                HStack(alignment: .top, spacing: AppSpacing.md) {
                    Image(AppIcon.bell)
                        .frame(width: AppIconSize.md, height: AppIconSize.md)
                        .foregroundStyle(AppColors.onSurface)
                    VStack(alignment: .leading, spacing: AppSpacing.xs) {
                        Text(notification.title)
                            .font(AppTypography.title)
                            .foregroundStyle(AppColors.onSurface)
                        Text(notification.body)
                            .font(AppTypography.body)
                            .foregroundStyle(AppColors.onSurfaceVariant)
                    }
                    Spacer(minLength: 0)
                }
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Strings.notificationsBannerLabel)
            Button(action: onDismiss) {
                Text(Strings.notificationsBannerDismiss)
                    .font(AppTypography.label)
                    .foregroundStyle(AppColors.primary)
                    .frame(minWidth: AppSize.touchTarget, minHeight: AppSize.touchTarget)
            }
            .accessibilityIdentifier("notifications.bannerDismiss")
        }
        .padding(AppSpacing.lg)
        .background(AppColors.surface, in: .rect(cornerRadius: AppRadius.lg))
        .shadow(AppElevation.low)
        .padding(AppSpacing.lg)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("notifications.banner")
        .transition(reduceMotion ? .opacity : .move(edge: .top).combined(with: .opacity))
        .task(id: notification.id) {
            if ProcessInfo.processInfo.arguments.contains("-showNotificationBanner") { return }
            try? await Task.sleep(for: .seconds(4))
            onDismiss()
        }
    }
}
