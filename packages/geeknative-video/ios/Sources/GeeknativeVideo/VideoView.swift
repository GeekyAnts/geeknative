import AVFoundation
import SwiftUI
import UIKit

/// AVPlayer view of the source stored by `VideoPlugin`.
public struct VideoView: View {
    @ObservedObject private var session = VideoSession.shared

    public init() {}

    public var body: some View {
        PlayerLayer(player: session.player)
            .accessibilityLabel("Video")
    }
}

private struct PlayerLayer: UIViewRepresentable {
    let player: AVPlayer

    func makeUIView(context: Context) -> PlayerUIView {
        let view = PlayerUIView()
        view.player = player
        return view
    }

    func updateUIView(_ view: PlayerUIView, context: Context) {
        view.player = player
    }
}

private final class PlayerUIView: UIView {
    override class var layerClass: AnyClass { AVPlayerLayer.self }

    var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }

    var player: AVPlayer? {
        get { playerLayer.player }
        set {
            playerLayer.player = newValue
            playerLayer.videoGravity = .resizeAspect
        }
    }
}
