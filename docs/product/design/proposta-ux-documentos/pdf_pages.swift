import Foundation
import PDFKit
let args = CommandLine.arguments
guard args.count >= 2, let doc = PDFDocument(url: URL(fileURLWithPath: args[1])) else { print("erro"); exit(1) }
print("pages=\(doc.pageCount)")
for i in 0..<doc.pageCount {
  let text = doc.page(at: i)?.string ?? ""
  let lines = text.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
  print("\(i+1): \(lines.prefix(3).joined(separator: " | ").prefix(170))")
}
