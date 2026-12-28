"""Drives the installed GateCamLive app on an emulator with rotation lock on. Prints what the screen does and saves pictures."""
import os, re, subprocess, sys, time
PKG = "com.darsportslab.gatecamlive"
os.makedirs("/tmp/shots", exist_ok=True)

def sh(*a):
    return subprocess.run(["adb", "shell", *a], capture_output=True, text=True).stdout

def shot(name):
    with open(f"/tmp/shots/{name}.png", "wb") as f:
        f.write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)

def nodes():
    sh("uiautomator", "dump", "/sdcard/u.xml")
    out = []
    for m in re.finditer(r"<node [^>]*>", sh("cat", "/sdcard/u.xml")):
        n = m.group(0)
        g = lambda k: (re.search(rf' {k}="([^"]*)"', n) or [None, ""])[1]
        b = list(map(int, re.findall(r"\d+", g("bounds"))))
        if len(b) == 4:
            out.append((g("text") or g("content-desc"), g("resource-id"), b))
    return out

def tap(what):
    for text, rid, b in nodes():
        if rid.endswith(what) or text.lower().startswith(what.lower()):
            sh("input", "tap", str((b[0] + b[2]) // 2), str((b[1] + b[3]) // 2))
            return True
    print("NOT FOUND", what, [t for t, _, _ in nodes() if t][:40])
    return False

def state(name):
    rot = re.search(r"mCurrentRotation=(\S+)|mRotation=(\S+)", sh("dumpsys", "window", "displays"))
    ins = sh("dumpsys", "window")
    bars = [l.strip()[:200] for l in ins.splitlines() if re.search(r"type=(statusBars|navigationBars).*visible=", l)][:4]
    ask = re.findall(r"(?:requestedOrientation|mOrientation|mLastOrientation)=\S+", sh("dumpsys", "activity", "activities"))[:4]
    texts = [t for t, _, _ in nodes() if t.strip()][:14]
    print(f"\n== {name}\n rotation {rot and rot.group(0)}\n asked {ask}\n bars {bars}\n screen {texts}", flush=True)
    shot(name)
    return rot.group(0) if rot else ""

subprocess.run(["adb", "install", "/tmp/app.apk"], check=True)
sh("settings", "put", "system", "accelerometer_rotation", "0")
sh("settings", "put", "system", "user_rotation", "0")
sh("pm", "grant", PKG, "android.permission.CAMERA")
sh("am", "start", "-n", f"{PKG}/.MainActivity")
time.sleep(15)
state("1-home")
ok = tap("Start flying"); time.sleep(8)
tap("Got it"); time.sleep(3)
rot = state("3-session")
sh("input", "keyevent", "HOME"); time.sleep(20)
sh("am", "start", "-n", f"{PKG}/.MainActivity"); time.sleep(8)
state("4-back")
tap("Close camera") or tap("dkEnd") or tap("End session"); time.sleep(4)
state("5-closed")
print("\nWebView", sh("dumpsys", "webviewupdate")[:300])
print(subprocess.run("adb logcat -d | grep -iE 'capacitor|chromium.*(console|error)|AndroidRuntime|gclcamera' | tail -60", shell=True, capture_output=True, text=True).stdout)
sys.exit(0 if ok and re.search("90|270|=1|=3", rot) else 1)
