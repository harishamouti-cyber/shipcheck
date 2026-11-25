import Foundation

func load(_ u: URL) async throws -> Data {
    try await URLSession.shared.data(from: u).0
}
