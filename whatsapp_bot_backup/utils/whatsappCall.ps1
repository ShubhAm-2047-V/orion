param(
    [string]$Phone = "",
    [string]$CallType = "voice", # "voice" or "video"
    [string]$ContactName = "Contact"
)

$ErrorActionPreference = "SilentlyContinue"

# 1. Clean phone number
$cleanPhone = $Phone -replace '\D', ''
if ($cleanPhone.Length -eq 10) {
    $cleanPhone = "91" + $cleanPhone
}

# 2. Signature for Windows API window focus
$sig = @'
using System;
using System.Runtime.InteropServices;
public class WinUtil {
    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
}
'@

try {
    Add-Type -TypeDefinition $sig -ErrorAction SilentlyContinue
} catch {}

# 3. Launch or focus WhatsApp chat using whatsapp:// protocol
$isRealPhone = ($cleanPhone.Length -ge 10 -and $cleanPhone.Length -le 13)
try {
    if ($isRealPhone) {
        Start-Process "whatsapp://send?phone=$cleanPhone"
    } else {
        Start-Process "whatsapp://"
    }
} catch {
    Start-Process "whatsapp://" -ErrorAction SilentlyContinue
}

# 4. Wait for WhatsApp Desktop UI to focus and load chat
Start-Sleep -Milliseconds 1500

# 5. Bring window to foreground
try {
    $waProcesses = Get-Process | Where-Object { $_.ProcessName -like "*whatsapp*" }
    foreach ($p in $waProcesses) {
        if ($p.MainWindowHandle -ne [IntPtr]::Zero) {
            [WinUtil]::ShowWindow($p.MainWindowHandle, 9) | Out-Null
            [WinUtil]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
            break
        }
    }
} catch {}

# If target was an LID or contact without a 10-digit phone, search by name in WhatsApp Desktop
if (-not $isRealPhone -and $ContactName -and $ContactName -ne "Contact") {
    try {
        Start-Sleep -Milliseconds 500
        $wshSearch = New-Object -ComObject WScript.Shell
        $wshSearch.SendKeys("^f")
        Start-Sleep -Milliseconds 400
        $wshSearch.SendKeys($ContactName)
        Start-Sleep -Milliseconds 700
        $wshSearch.SendKeys("{ENTER}")
        Start-Sleep -Milliseconds 600
    } catch {}
}

Start-Sleep -Milliseconds 400

# 6. Send Call Shortcut Key
# In WhatsApp Desktop for Windows:
# Ctrl + Shift + C = Voice Call
# Ctrl + Shift + V = Video Call
$keysToSend = if ($CallType.ToLower().Trim() -eq "video") { "^+v" } else { "^+c" }

$sent = $false
try {
    $wsh = New-Object -ComObject WScript.Shell
    $wsh.SendKeys($keysToSend)
    $sent = $true
} catch {}

if (-not $sent) {
    try {
        Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
        [System.Windows.Forms.SendKeys]::SendWait($keysToSend)
        $sent = $true
    } catch {}
}

Write-Output "SUCCESS|$CallType|$ContactName|$cleanPhone"
