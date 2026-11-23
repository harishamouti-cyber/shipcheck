import Foundation
import SwiftUI

struct AIConsentView: View {
    @AppStorage("aiConsent") private var agreed = false
    var body: some View {
        VStack {
            Text("Your questions are sent to OpenAI to write an answer. Nothing else about you is shared.")
            Button("I agree") { agreed = true }
        }
    }
}

final class AssistantClient {
    private let endpoint = URL(string: "https://api.openai.com/v1/chat/completions")!

    func ask(_ question: String) async throws -> String {
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.httpBody = try JSONEncoder().encode(["prompt": question])
        let (data, _) = try await URLSession.shared.data(for: request)
        return String(decoding: data, as: UTF8.self)
    }
}
