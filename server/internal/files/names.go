package files

import "strings"

// SplitName is a file name's name and extension, as Node's path.parse gives them: the name is the file's own (anything
// before its last "/" goes), and the extension runs from its last ".", unless that's its first character, so ".hidden"
// is a name with no extension. "Dr. Mario (World).gb" is "Dr. Mario (World)" and ".gb"
func SplitName(fileName string) (name, extension string) {
	base := fileName
	if slash := strings.LastIndex(base, "/"); slash >= 0 {
		base = base[slash+1:]
	}
	if dot := strings.LastIndex(base, "."); dot > 0 {
		return base[:dot], base[dot:]
	}
	return base, ""
}

// Extension is a file name's extension, as SplitName gives it
func Extension(fileName string) string {
	_, extension := SplitName(fileName)
	return extension
}
