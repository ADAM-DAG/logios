"""dmgbuild layout. The only visible items are the signed bundle and Applications."""
from pathlib import Path

root = Path(defines["work"])
files = [str(root / "Logios.app")]
symlinks = {"Applications": "/Applications"}
background = str(root / "Install.png")
icon = str(root / "Logios.app/Contents/Resources/Logios.icns")
window_rect = ((180, 160), (600, 366))
icon_locations = {"Logios.app": (158, 172), "Applications": (442, 172)}
icon_size = 108
text_size = 14
format = "UDZO"
