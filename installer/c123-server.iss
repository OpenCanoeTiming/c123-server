; Inno Setup script for C123 Server
; ==================================
;
; Build via: npm run build:installer:local
;
; The payload at build-output/ is produced by
; scripts/prepare-installer-payload.js and contains everything we ship:
; portable Node.js runtime, compiled app, production node_modules, docs.
;
; This script:
;   1. Installs files to {autopf}\C123 Server
;   2. Adds a Windows Firewall rule for TCP/27123
;   3. Creates a Start Menu shortcut (launched via wscript.exe launcher.vbs
;      to avoid a console-window flash)
;   4. Sets AUMID on the shortcut for WinRT toast notifications
;   5. On upgrade: migrates away from old Windows service if present
;   6. On uninstall: removes firewall rule, deletes files
;
; User settings in %APPDATA%\c123-server\ are NEVER touched.

#include "iss-defines.iss"

#define AppName       "C123 Server"
#define AppPublisher  "Open Canoe Timing"
#define AppURL        "https://github.com/OpenCanoeTiming/c123-server"
#define ServerPort    "27123"
#define FirewallRule  "C123 Server"
; AUMID must match the constant in src/tray/NotificationManager.ts
#define AUMID         "OpenCanoeTiming.C123Server"
; Legacy service ID — only used by migration code in PrepareToInstall.
; Remove after a few releases when all users have upgraded.
#define LegacyServiceId "c123server.exe"

[Setup]
; Stable GUID — never change after first release or upgrades will break.
AppId={{B5C9F3E1-7A2D-4B5E-9F8C-1A3B4D5E6F7A}
AppName={#AppName}
; Version, name and file name come from iss-defines.iss (scripts/installer-version.mjs), derived from the package.json
; version: "C123 Server 2.0.0" for a release, "C123 Server 2.0.0 preview" with version 2.0.0-preview.<commit> otherwise.
AppVersion={#AppVersion}
AppVerName={#AppDisplayName}
AppPublisher={#AppPublisher}
AppPublisherURL={#AppURL}
AppSupportURL={#AppURL}/issues
AppUpdatesURL={#AppURL}/releases
VersionInfoVersion={#AppFileVersion}
VersionInfoTextVersion={#AppVersion}
VersionInfoDescription={#AppName} installer (build {#BuildCommit})
VersionInfoCopyright=Copyright (C) 2025-2026 {#AppPublisher}

DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
DisableDirPage=auto
AllowNoIcons=yes

PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

; Prevent two installer instances from racing on the firewall.
SetupMutex=C123ServerSetupMutex
; Let Inno Setup's restart manager detect and close a running instance.
CloseApplications=yes

; Compress hard — node.exe is ~70 MB and compresses well.
Compression=lzma2/ultra64
SolidCompression=yes
LZMAUseSeparateProcess=yes

OutputDir=Output
OutputBaseFilename={#OutputName}
WizardStyle=modern
ShowLanguageDialog=auto

LicenseFile=..\build-output\LICENSE
InfoAfterFile=..\build-output\README.txt

; Uninstaller polish
UninstallDisplayName={#AppDisplayName}
UninstallDisplayIcon={app}\c123-server.ico

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"

[Files]
Source: "..\build-output\runtime\*"; DestDir: "{app}\runtime"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\build-output\app\*";     DestDir: "{app}\app";     Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\build-output\docs\*";  DestDir: "{app}\docs";    Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\build-output\LICENSE";   DestDir: "{app}";         Flags: ignoreversion
Source: "..\build-output\README.txt"; DestDir: "{app}";        Flags: ignoreversion
Source: "launcher.vbs";               DestDir: "{app}";        Flags: ignoreversion
Source: "c123-server.ico";            DestDir: "{app}";        Flags: ignoreversion
Source: "..\build-output\stamp-aumid.exe"; DestDir: "{app}";   Flags: ignoreversion

[InstallDelete]
; Migration: remove old files from the service-based architecture
Type: files; Name: "{app}\tray-launcher.vbs"
; Remove old Startup shortcut for standalone tray monitor
Type: files; Name: "{userstartup}\{#AppName} Tray.lnk"

[Icons]
; Start Menu: launch the server (tray icon appears, no console window)
Name: "{group}\{#AppName}"; Filename: "{sys}\wscript.exe"; \
  Parameters: """{app}\launcher.vbs"""; \
  WorkingDir: "{app}"; \
  IconFilename: "{app}\c123-server.ico"; \
  Comment: "Start C123 Server"
Name: "{group}\{#AppName} Dashboard"; Filename: "http://localhost:{#ServerPort}"
Name: "{group}\{#AppName} README"; Filename: "{app}\README.txt"
Name: "{group}\Uninstall {#AppName}"; Filename: "{uninstallexe}"

[Run]
; 1. Delete any stale firewall rule with the same name. `netsh add rule` is
;    NOT idempotent — it appends a duplicate on every upgrade. Deleting first
;    keeps the rule set clean across many upgrades.
Filename: "{sys}\netsh.exe"; \
  Parameters: "advfirewall firewall delete rule name=""{#FirewallRule}"""; \
  Flags: runhidden waituntilterminated; \
  StatusMsg: "Refreshing Windows Firewall rule..."

; 2. Open firewall port for incoming scoreboard/admin connections.
Filename: "{sys}\netsh.exe"; \
  Parameters: "advfirewall firewall add rule name=""{#FirewallRule}"" dir=in action=allow protocol=TCP localport={#ServerPort}"; \
  Flags: runhidden waituntilterminated; \
  StatusMsg: "Configuring Windows Firewall..."

; 3. Start the server now (optional, post-install)
Filename: "{sys}\wscript.exe"; \
  Parameters: """{app}\launcher.vbs"""; \
  WorkingDir: "{app}"; \
  Description: "Start {#AppName} now"; \
  Flags: postinstall nowait skipifsilent

; 4. Open the admin dashboard in the default browser after install.
Filename: "http://localhost:{#ServerPort}"; \
  Description: "Open {#AppName} dashboard in browser"; \
  Flags: postinstall shellexec nowait skipifsilent unchecked

[UninstallRun]
; Remove firewall rule before files are deleted.
Filename: "{sys}\netsh.exe"; \
  Parameters: "advfirewall firewall delete rule name=""{#FirewallRule}"""; \
  Flags: runhidden waituntilterminated; \
  RunOnceId: "DelFirewallRule"

[Code]
// ====================================================================
// Legacy service migration (remove after a few releases)
// ====================================================================
//
// Users upgrading from the service-based version (pre-v0.2) will have
// a registered Windows service "c123server.exe". We need to stop it,
// uninstall it, and clean up before proceeding with the new install.

function IsServiceInstalled(ServiceId: string): Boolean;
begin
  Result := RegKeyExists(HKEY_LOCAL_MACHINE,
    'SYSTEM\CurrentControlSet\Services\' + ServiceId);
end;

function IsServiceStopped(ServiceId: string): Boolean;
var
  ResultCode: Integer;
begin
  Result := Exec(ExpandConstant('{cmd}'),
    '/c sc query ' + ServiceId + ' | findstr /C:"STOPPED" >nul',
    '', SW_HIDE, ewWaitUntilTerminated, ResultCode) and (ResultCode = 0);
end;

function WaitForServiceStopped(ServiceId: string; TimeoutMs: Integer): Boolean;
var
  Elapsed: Integer;
begin
  Result := IsServiceStopped(ServiceId);
  Elapsed := 0;
  while (not Result) and (Elapsed < TimeoutMs) do
  begin
    Sleep(500);
    Elapsed := Elapsed + 500;
    Result := IsServiceStopped(ServiceId);
  end;
end;

function WaitForServiceRemoved(ServiceId: string; TimeoutMs: Integer): Boolean;
var
  Elapsed: Integer;
begin
  Result := not IsServiceInstalled(ServiceId);
  Elapsed := 0;
  while (not Result) and (Elapsed < TimeoutMs) do
  begin
    Sleep(500);
    Elapsed := Elapsed + 500;
    Result := not IsServiceInstalled(ServiceId);
  end;
end;

function RunCli(Subcommand: string): Integer;
var
  AppPath: string;
  ResultCode: Integer;
begin
  AppPath := ExpandConstant('{app}');
  if not Exec(AppPath + '\runtime\node.exe',
    '"' + AppPath + '\app\dist\cli.js" ' + Subcommand,
    AppPath + '\app', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
  begin
    Result := -1;
    Exit;
  end;
  Result := ResultCode;
end;

// End a running server before files are copied: the supervisor first (else it
// restarts its child), then the on-site child it spawned. A legacy server's
// tray process also runs cli.js from this directory and ends in the first
// pass. Only processes whose executable is this install's runtime\node.exe
// are matched, never other node.exe instances (nor Setup itself, whose
// command line mentions the directory). Get-CimInstance, not the wmic.exe
// removed in Windows 11 24H2.
procedure KillFromInstall(CommandLineLike: string);
var
  ResultCode: Integer;
  Node: string;
begin
  Node := ExpandConstant('{app}\runtime\node.exe');
  StringChangeEx(Node, '''', '''''', True);
  Exec('powershell.exe',
    '-NoProfile -NonInteractive -Command "Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq ''' + Node +
    ''' -and $_.CommandLine -like ''' + CommandLineLike +
    ''' } | Invoke-CimMethod -MethodName Terminate | Out-Null"',
    '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;

procedure KillRunningServer;
begin
  KillFromInstall('*cli.js*');
  KillFromInstall('*');
  // Terminate returns before the files are released.
  Sleep(1000);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  StopExitCode: Integer;
  UninstallExitCode: Integer;
begin
  Result := '';
  NeedsRestart := False;

  // End a running server: the supervisor, then its child (or a legacy tray process)
  KillRunningServer;

  // Legacy migration: remove old Windows service if present
  if not IsServiceInstalled('{#LegacyServiceId}') then
    Exit;

  Log('Upgrade path: legacy service detected, migrating to tray app.');

  // 1. Request stop.
  Exec(ExpandConstant('{sys}\sc.exe'), 'stop {#LegacyServiceId}',
    '', SW_HIDE, ewWaitUntilTerminated, StopExitCode);

  // 2. Wait for STOPPED (15 s budget).
  if not WaitForServiceStopped('{#LegacyServiceId}', 15000) then
  begin
    Result := 'The legacy C123 Server service did not stop within 15 seconds. ' +
      'Please stop it manually (services.msc) and run Setup again.';
    Exit;
  end;

  // 3. Uninstall via CLI.
  UninstallExitCode := RunCli('uninstall');
  if UninstallExitCode <> 0 then
  begin
    Result := 'Failed to uninstall the legacy C123 Server service (exit code ' +
      IntToStr(UninstallExitCode) + '). ' +
      'You may need to remove it manually: sc.exe delete {#LegacyServiceId}';
    Exit;
  end;

  // 4. Wait for registry cleanup (10 s budget).
  if not WaitForServiceRemoved('{#LegacyServiceId}', 10000) then
  begin
    Result := 'The legacy service was uninstalled but its registry entry persists. ' +
      'Please reboot and retry.';
    Exit;
  end;

  Log('Legacy service removed successfully.');
end;

// After files are copied, create a Start Menu shortcut with the AUMID
// so WinRT toast notifications show under the correct app identity.
// Uses stamp-aumid.exe (compiled C# helper) instead of inline PowerShell
// to avoid escaping/marshalling issues with Add-Type COM interop.
procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
  LnkPath, StampExe, Params: string;
begin
  if CurStep <> ssPostInstall then
    Exit;

  WizardForm.StatusLabel.Caption := 'Configuring notifications...';

  LnkPath := ExpandConstant('{group}\{#AppName}.lnk');
  StampExe := ExpandConstant('{app}\stamp-aumid.exe');

  // stamp-aumid.exe <lnk> <aumid> [target] [args] [icon] [workdir]
  Params := '"' + LnkPath + '"'
    + ' "' + '{#AUMID}' + '"'
    + ' "' + ExpandConstant('{sys}\wscript.exe') + '"'
    + ' """' + ExpandConstant('{app}\launcher.vbs') + '"""'
    + ' "' + ExpandConstant('{app}\c123-server.ico') + '"'
    + ' "' + ExpandConstant('{app}') + '"';

  if not Exec(StampExe, Params, '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
  begin
    Log('stamp-aumid.exe failed to launch — toast notifications will use balloon fallback.');
    Exit;
  end;

  // Non-fatal: if AUMID stamping fails, notifications fall back to balloon tooltips.
  if ResultCode <> 0 then
    Log('stamp-aumid.exe returned exit code ' + IntToStr(ResultCode)
      + ' — toast notifications will use balloon fallback.');
end;
