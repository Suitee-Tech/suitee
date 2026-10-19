import Foundation
import CoreGraphics
import ImageIO

let args = CommandLine.arguments
guard args.count >= 4 else { print("usage: render_pdf <pdf> <outdir> <pages...>"); exit(1) }
let url = URL(fileURLWithPath: args[1])
guard let doc = CGPDFDocument(url as CFURL) else { print("cannot open"); exit(1) }
print("pages=\(doc.numberOfPages)")
let outdir = URL(fileURLWithPath: args[2])
try? FileManager.default.createDirectory(at: outdir, withIntermediateDirectories: true)
for p in args.dropFirst(3) {
  guard let n = Int(p), n >= 1, n <= doc.numberOfPages, let page = doc.page(at: n) else { continue }
  let rect = page.getBoxRect(.mediaBox)
  let scale: CGFloat = 2.0
  let w = Int(rect.width * scale), h = Int(rect.height * scale)
  guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { continue }
  ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
  ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
  ctx.scaleBy(x: scale, y: scale)
  ctx.drawPDFPage(page)
  guard let img = ctx.makeImage() else { continue }
  let out = outdir.appendingPathComponent("page-\(n).png")
  guard let dest = CGImageDestinationCreateWithURL(out as CFURL, "public.png" as CFString, 1, nil) else { continue }
  CGImageDestinationAddImage(dest, img, nil)
  CGImageDestinationFinalize(dest)
  print(out.path)
}
