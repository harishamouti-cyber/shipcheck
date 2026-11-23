import Foundation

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
