import SwiftUI
import FirebaseAuth
import AppTrackingTransparency

struct SettingsView: View {
    var body: some View {
        List {
            Button("Delete account", role: .destructive) { deleteAccount() }
        }
        .onAppear { ATTrackingManager.requestTrackingAuthorization { _ in } }
    }

    func deleteAccount() {
        Auth.auth().currentUser?.delete { _ in }
    }
}
