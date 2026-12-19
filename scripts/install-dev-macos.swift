import Foundation
import CoreServices

let source = CommandLine.arguments[1]
let destination = CommandLine.arguments[2]
let flags = FileManager.default.fileExists(atPath: destination) ? RENAME_SWAP : RENAME_EXCL
guard renamex_np(source, destination, UInt32(flags)) == 0 else {
    perror("Installing MeTerm Dev")
    exit(1)
}
let status = LSRegisterURL(URL(fileURLWithPath: destination) as CFURL, true)
guard status == noErr else {
    fputs("Launch Services registration failed: \\(status)\\n", stderr)
    exit(1)
}
