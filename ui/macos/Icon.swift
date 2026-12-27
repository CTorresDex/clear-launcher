import AppKit

// Draw the same original cube mark as the desktop header, in an inset macOS tile.
let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil, pixelsWide:1024, pixelsHigh:1024,
                              bitsPerSample:8, samplesPerPixel:4, hasAlpha:true,
                              isPlanar:false, colorSpaceName:.deviceRGB, bytesPerRow:0, bitsPerPixel:0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:bitmap)
let tile = NSBezierPath(roundedRect:NSRect(x:96,y:96,width:832,height:832),xRadius:188,yRadius:188)
NSGradient(starting:NSColor(red:0.18,green:0.22,blue:0.29,alpha:1),
           ending:NSColor(red:0.055,green:0.075,blue:0.11,alpha:1))!.draw(in:tile,angle:-90)
func face(_ rgb:Int,_ xy:[CGFloat]) {
    let path = NSBezierPath()
    for i in stride(from:0,to:xy.count,by:2) {
        let point = NSPoint(x:512+(xy[i]-32)*10, y:512-(xy[i+1]-32)*10)
        if i == 0 { path.move(to:point) } else { path.line(to:point) }
    }
    path.close()
    NSColor(red:CGFloat(rgb>>16)/255,green:CGFloat(rgb>>8 & 255)/255,
            blue:CGFloat(rgb & 255)/255,alpha:1).set()
    path.fill()
    path.stroke()
}
face(0xbcf665,[2,16,32,1,62,16,32,31])
face(0x72cd47,[2,16,32,31,32,63,2,48])
face(0x399d50,[32,31,62,16,62,48,32,63])
face(0x25653e,[16,31,32,39,32,54,16,46])
face(0x193b36,[32,39,48,31,48,46,32,54])
face(0x507e37,[16,31,32,23,48,31,32,39])
try bitmap.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:CommandLine.arguments[1]))
