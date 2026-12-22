import UIKit
import CoreImage
import Vision
import CoreVideo

/// Deliberately excludes face landmarks. A match means similar framing/pose, never identity.
struct PulsePoseAnchor {
    let joints:[CGPoint]
    let background:[UInt8]
    let silhouette:CGRect
}
enum PulseFit: String {case camera, manual, left, right, up, down, pose, candidate}
final class PulsePose {
    let context=CIContext(options:[.cacheIntermediates:false])
    let names:[VNHumanBodyPoseObservation.JointName]=[.leftShoulder,.rightShoulder,.leftElbow,.rightElbow,.leftHip,.rightHip]
    private var since:Double?,previous:Double?,samples=0
    func reset(){since=nil;previous=nil;samples=0}
    func stable(_ value:PulseFit,at time:Double)->Bool {
        guard value == .candidate else{reset();return false}
        if let old=previous,time<=old || time-old>0.6 {reset()}
        if since==nil {since=time};previous=time;samples+=1
        return samples>=5 && time-(since ?? time)>=1.2
    }
    func read(_ p:CVPixelBuffer)->PulsePoseAnchor?{
        let r=VNDetectHumanBodyPoseRequest()
        do{try VNImageRequestHandler(cvPixelBuffer:p,orientation:.up,options:[:]).perform([r])
            guard let people=r.results,people.count==1 else{return nil}
            let obs=people[0],pts=try names.map{n->CGPoint in
                let v=try obs.recognizedPoint(n);guard v.confidence>=0.60 else{throw NSError(domain:"Pose",code:1)}
                return CGPoint(x:v.location.x,y:1-v.location.y)
            }
            guard pts.allSatisfy({$0.x>=0 && $0.x<=1 && $0.y>=0 && $0.y<=1}),
                  let x0=pts.map(\.x).min(),let x1=pts.map(\.x).max(),let y0=pts.map(\.y).min(),let y1=pts.map(\.y).max(),
                  x1-x0>0.09,y1-y0>0.13 else{return nil}
            let box=CGRect(x:x0-0.09,y:y0-(y1-y0)*0.60,width:x1-x0+0.18,height:(y1-y0)*2.1)
            let ci=CIImage(cvPixelBuffer:p),w=24,h=32,small=ci.transformed(by:CGAffineTransform(scaleX:CGFloat(w)/ci.extent.width,y:CGFloat(h)/ci.extent.height))
            var rgba=[UInt8](repeating:0,count:w*h*4);context.render(small,toBitmap:&rgba,rowBytes:w*4,bounds:CGRect(x:0,y:0,width:w,height:h),format:.RGBA8,colorSpace:CGColorSpaceCreateDeviceRGB())
            var grid=[UInt8](repeating:0,count:w*h)
            // CI renders with lower-left origin. Normalize to the top-left display coordinate plane.
            for y in 0..<h{for x in 0..<w{let j=4*((h-1-y)*w+x);grid[y*w+x]=UInt8((Int(rgba[j])*30+Int(rgba[j+1])*59+Int(rgba[j+2])*11)/100)}}
            return PulsePoseAnchor(joints:pts,background:grid,silhouette:box)
        }catch{return nil}
    }
    func result(_ a:PulsePoseAnchor?,_ b:PulsePoseAnchor?)->PulseFit{
        guard let a,let b,a.background.count==768,b.background.count==768,a.joints.count==6,b.joints.count==6 else{return .manual}
        var vals=[(Double,Double)]()
        for y in 1..<31{for x in 1..<23{let pt=CGPoint(x:(CGFloat(x)+0.5)/24,y:(CGFloat(y)+0.5)/32)
            if !a.silhouette.contains(pt) && !b.silhouette.contains(pt) {let j=y*24+x;vals.append((Double(a.background[j]),Double(b.background[j])))}
        }}
        guard vals.count>=160 else{return .manual}
        let n=Double(vals.count),ma=vals.reduce(0){$0+$1.0}/n,mb=vals.reduce(0){$0+$1.1}/n
        var va=0.0,vb=0.0,c=0.0,d=0.0
        for (u,v) in vals{let x=u-ma,y=v-mb;va+=x*x;vb+=y*y;c+=x*y;d+=abs(u-v)}
        guard min(va,vb)/n>=110 else{return .manual}
        guard c/sqrt(va*vb)>=0.92,d/n<=14,abs(ma-mb)<=13 else{return .camera}
        let diff=zip(a.joints,b.joints).map{(p,q) in CGPoint(x:p.x-q.x,y:p.y-q.y)}
        let dx=diff.reduce(CGFloat.zero){$0+$1.x}/6,dy=diff.reduce(CGFloat.zero){$0+$1.y}/6
        if max(abs(dx),abs(dy))>0.037 {
            if abs(dx)>=abs(dy){return dx>0 ? .right:.left}
            return dy>0 ? .down:.up
        }
        let maxErr=diff.map{hypot($0.x,$0.y)}.max() ?? 1
        return maxErr<=0.062 ? .candidate:.pose
    }
    static func outline(_ a:PulsePoseAnchor)->UIImage{
        let rect=CGRect(x:0,y:0,width:240,height:320)
        let fmt=UIGraphicsImageRendererFormat();fmt.scale=1;fmt.opaque=false
        return UIGraphicsImageRenderer(size:rect.size,format:fmt).image{ ctx in
            let c=ctx.cgContext;c.setStrokeColor(UIColor.red.cgColor);c.setLineWidth(2.4);c.setLineCap(.round)
            let p=a.joints.map{CGPoint(x:$0.x*240,y:$0.y*320)}
            // Empty shoulder/torso contour and upper-arm guide; no face/photo/identity.
            c.beginPath();c.move(to:p[0]);c.addLine(to:p[1]);c.addLine(to:p[5]);c.addLine(to:p[4]);c.closePath();c.strokePath()
            for (s,e) in [(0,2),(1,3)]{c.move(to:p[s]);c.addLine(to:p[e]);c.strokePath()}
        }
    }
}
