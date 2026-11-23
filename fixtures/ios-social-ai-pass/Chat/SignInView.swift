import SwiftUI
import AuthenticationServices
import GoogleSignIn
import FirebaseAuth

struct SignInView: View {
    @State private var email = ""
    @State private var password = ""

    var body: some View {
        VStack {
            SignInWithAppleButton(.signIn) { request in
                request.requestedScopes = [.fullName, .email]
            } onCompletion: { _ in }
            Button("Continue with Google") { signInWithGoogle() }
            Button("Create account") { register() }
        }
    }

    func signInWithGoogle() {
        GIDSignIn.sharedInstance.signIn(withPresenting: rootViewController) { result, error in }
    }

    func register() {
        Auth.auth().createUser(withEmail: email, password: password) { _, _ in }
        UserDefaults.standard.set(true, forKey: "signedUp")
    }
}
