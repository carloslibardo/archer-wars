# archer-wars-dev Windows bootstrap: dev toolchain + key-based OpenSSH for remote drive
$ErrorActionPreference = "Continue"
Start-Transcript -Path C:\aw-startup.log -Append

# --- Chocolatey + git + node ---
if (-not (Get-Command choco -ErrorAction SilentlyContinue)) {
  [System.Net.ServicePointManager]::SecurityProtocol = 3072
  Invoke-Expression ((New-Object System.Net.WebClient).DownloadString('https://community.chocolatey.org/install.ps1'))
  $env:Path = "$env:Path;C:\ProgramData\chocolatey\bin"
}
choco install -y git nodejs-lts

# --- builder admin user (key-auth target) ---
$pw = ConvertTo-SecureString ("Aw!" + [guid]::NewGuid().ToString("N")) -AsPlainText -Force
if (-not (Get-LocalUser -Name builder -ErrorAction SilentlyContinue)) {
  New-LocalUser -Name builder -Password $pw -PasswordNeverExpires -AccountNeverExpires
}
Add-LocalGroupMember -Group Administrators -Member builder -ErrorAction SilentlyContinue

# --- OpenSSH Server ---
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0
Set-Service sshd -StartupType Automatic
Start-Service sshd
New-NetFirewallRule -Name sshd -DisplayName 'OpenSSH Server' -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22 -ErrorAction SilentlyContinue
# default shell = powershell for non-interactive ssh commands
New-ItemProperty -Path "HKLM:\SOFTWARE\OpenSSH" -Name DefaultShell -Value "C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe" -PropertyType String -Force -ErrorAction SilentlyContinue

# --- inject builder pubkey (admins use the shared file on Windows OpenSSH) ---
$akf = "C:\ProgramData\ssh\administrators_authorized_keys"
$pub = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBt2LyV6WTAlCxF6L7Kj9S9zzUOX1O2vq0X5zGaMDbPP archer-wars-builder"
Set-Content -Path $akf -Value $pub -Encoding ascii
icacls $akf /inheritance:r
icacls $akf /grant "Administrators:F" "SYSTEM:F"

Stop-Transcript
