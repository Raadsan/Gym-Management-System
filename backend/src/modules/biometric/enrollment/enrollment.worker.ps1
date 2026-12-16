# 32-bit ZKTeco Standalone SDK worker. Windows PowerShell 5.1.
# Reads one JSON request from stdin. Writes JSON lines to stdout.
# Default paths never write fingerprint templates.
# PoC-only actions (export-templates / restore-templates / delete-finger) are explicit and gated by the Node caller.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

function Write-Json($obj) {
  $json = $obj | ConvertTo-Json -Compress -Depth 6
  [Console]::Out.WriteLine($json)
}

function Last-SdkError($zk) {
  $code = 0
  try { $zk.GetLastError([ref]$code) | Out-Null } catch { return $null }
  return $code
}

function Read-DeviceUsers($zk) {
  $users = New-Object System.Collections.Generic.List[object]
  $ready = $zk.ReadAllUserID(1)
  if (-not $ready) {
    throw "ReadAllUserID failed (GetLastError=$(Last-SdkError $zk))"
  }
  while ($true) {
    $enroll = ""
    $name = ""
    $password = ""
    $privilege = 0
    $enabled = $false
    $more = $zk.SSR_GetAllUserInfo(1, [ref]$enroll, [ref]$name, [ref]$password, [ref]$privilege, [ref]$enabled)
    if (-not $more) { break }
    if ($enroll) {
      $users.Add([pscustomobject]@{
        userId = [string]$enroll
        name = [string]$name
        privilege = [int]$privilege
        enabled = [bool]$enabled
      })
    }
  }
  return $users
}

function Read-DeviceUserIds($zk) {
  $ids = New-Object System.Collections.Generic.List[string]
  foreach ($user in (Read-DeviceUsers $zk)) {
    $ids.Add([string]$user.userId)
  }
  return $ids
}

function Find-DeviceUser($zk, $userId) {
  foreach ($user in (Read-DeviceUsers $zk)) {
    if ([string]$user.userId -eq [string]$userId) { return $user }
  }
  return $null
}

function Test-AnyTemplate($zk, $userId) {
  foreach ($finger in 0..9) {
    $probe = Test-Template $zk $userId $finger
    if ($probe.ok) {
      return @{
        ok = $true
        fingerIndex = [int]$finger
        length = [int]$probe.length
        method = [string]$probe.method
      }
    }
  }
  return @{ ok = $false; fingerIndex = $null; length = 0; method = $null }
}

function Test-Template($zk, $userId, $finger) {
  $flag = 0
  $tmp = ""
  $length = 0
  $ok = $false
  try {
    $ok = $zk.GetUserTmpExStr(1, [string]$userId, [int]$finger, [ref]$flag, [ref]$tmp, [ref]$length)
  } catch {
    $tmp = $null
    return @{ ok = $false; length = 0; method = "GetUserTmpExStr"; detail = "GetUserTmpExStr call failed" }
  }
  $tmp = $null
  if ($ok -and [int]$length -gt 0) {
    return @{ ok = $true; length = [int]$length; method = "GetUserTmpExStr"; detail = "" }
  }
  $tmp2 = ""
  $length2 = 0
  $ok2 = $false
  try {
    $ok2 = $zk.SSR_GetUserTmpStr(1, [string]$userId, [int]$finger, [ref]$tmp2, [ref]$length2)
  } catch {
    $tmp2 = $null
    return @{ ok = $false; length = 0; method = "SSR_GetUserTmpStr"; detail = "template was not readable" }
  }
  $tmp2 = $null
  if ($ok2 -and [int]$length2 -gt 0) {
    return @{ ok = $true; length = [int]$length2; method = "SSR_GetUserTmpStr"; detail = "" }
  }
  return @{ ok = $false; length = 0; method = "GetUserTmpExStr"; detail = "template was not found" }
}

# Verified signature (ZKEMSDK / iFace docs + existing worker usage):
# GetUserTmpExStr(machine, enrollNumber BSTR, fingerIndex, [ref]flag, [ref]tmp BSTR, [ref]length)
function Read-TemplateExStr($zk, $userId, $finger) {
  $flag = 0
  $tmp = ""
  $length = 0
  $ok = $false
  try {
    $ok = $zk.GetUserTmpExStr(1, [string]$userId, [int]$finger, [ref]$flag, [ref]$tmp, [ref]$length)
  } catch {
    return @{
      ok = $false
      present = $false
      fingerIndex = [int]$finger
      flag = $null
      template = $null
      length = 0
      method = "GetUserTmpExStr"
      detail = "GetUserTmpExStr exception: $($_.Exception.Message)"
    }
  }
  if ($ok -and [int]$length -gt 0 -and $tmp) {
    return @{
      ok = $true
      present = $true
      fingerIndex = [int]$finger
      flag = [int]$flag
      template = [string]$tmp
      length = [int]$length
      method = "GetUserTmpExStr"
      detail = ""
    }
  }
  return @{
    ok = $true
    present = $false
    fingerIndex = [int]$finger
    flag = $null
    template = $null
    length = 0
    method = "GetUserTmpExStr"
    detail = "template not found"
  }
}

function Remove-DeviceUserEnroll($zk, $userId) {
  # SSR_DeleteEnrollData(machine, enrollNumber BSTR, backupNumber)
  # backup 12 = delete user (fingerprints + card + password)
  # Prefer Ext with 12; fall back to base overload; never use the invalid 2-arg form.
  $id = [string]$userId
  $attempts = @(
    @{ method = "SSR_DeleteEnrollDataExt"; backup = 12 },
    @{ method = "SSR_DeleteEnrollData"; backup = 12 },
    @{ method = "SSR_DeleteEnrollDataExt"; backup = 13 },
    @{ method = "SSR_DeleteEnrollData"; backup = 11 }
  )
  $lastError = $null
  foreach ($attempt in $attempts) {
    try {
      $removed = $false
      if ($attempt.method -eq "SSR_DeleteEnrollDataExt") {
        $removed = [bool]$zk.SSR_DeleteEnrollDataExt(1, $id, [int]$attempt.backup)
      } else {
        $removed = [bool]$zk.SSR_DeleteEnrollData(1, $id, [int]$attempt.backup)
      }
      if ($removed) {
        return @{ ok = $true; method = $attempt.method; backupNumber = $attempt.backup }
      }
      $lastError = Last-SdkError $zk
    } catch {
      $lastError = $_.Exception.Message
    }
  }
  return @{ ok = $false; method = "SSR_DeleteEnrollData"; error = $lastError }
}

function Remove-CreatedUser($zk) {
  if (-not $script:createdUser) { return $true }
  $result = Remove-DeviceUserEnroll $zk $script:request.userId
  if ($result.ok) { $script:createdUser = $false }
  return [bool]$result.ok
}

function Restore-Device($zk, $connected) {
  if (-not $connected) { return }
  foreach ($step in @("CancelOperation", "StartIdentify")) {
    try { $zk.$step() | Out-Null } catch { }
  }
  try { $zk.EnableDevice(1, $true) | Out-Null } catch { }
  try { $zk.Disconnect() | Out-Null } catch { }
}

$raw = [Console]::In.ReadToEnd()
$request = $raw | ConvertFrom-Json
$zk = $null
$connected = $false
$createdUser = $false

try {
  $zk = New-Object -ComObject zkemkeeper.ZKEM
  Write-Json @{ progress = "connecting" }
  $connected = [bool]$zk.Connect_Net([string]$request.ip, [int]$request.port)
  if (-not $connected) {
    Write-Json @{ ok = $false; code = "DEVICE_OFFLINE"; error = "Connect_Net failed"; sdkError = (Last-SdkError $zk) }
    exit 0
  }

  # Live identity gate (lifecycle APPLY): reject before any template mutation/read
  # when the caller supplies expectedIp / expectedSerial.
  if ($request.expectedIp) {
    if ([string]$request.ip.Trim() -ne [string]$request.expectedIp.Trim()) {
      Write-Json @{
        ok = $false
        code = "DEVICE_IP_MISMATCH"
        error = "Connect IP does not match expected allowlisted IP"
        expected = [string]$request.expectedIp
        got = [string]$request.ip
      }
      exit 0
    }
  }
  if ($request.expectedSerial) {
    $liveSerial = ""
    $snOk = $false
    try { $snOk = [bool]$zk.GetSerialNumber(1, [ref]$liveSerial) } catch { $snOk = $false }
    if (-not $snOk -or -not $liveSerial) {
      Write-Json @{
        ok = $false
        code = "DEVICE_IDENTITY_UNAVAILABLE"
        error = "Could not read live device serial after connect"
      }
      exit 0
    }
    if ([string]$liveSerial.Trim() -ne [string]$request.expectedSerial.Trim()) {
      Write-Json @{
        ok = $false
        code = "DEVICE_SERIAL_MISMATCH"
        error = "Live device serial does not match allowlist"
        expected = [string]$request.expectedSerial
        got = [string]$liveSerial
      }
      exit 0
    }
  }

  if ($request.action -eq "list") {
    $ids = Read-DeviceUserIds $zk
    Write-Json @{ ok = $true; userIds = ($ids -join ",") }
    exit 0
  }

  if ($request.action -eq "list-users") {
    $users = @(Read-DeviceUsers $zk | ForEach-Object {
      @{
        userId = $_.userId
        name = $_.name
        privilege = $_.privilege
        enabled = $_.enabled
      }
    })
    Write-Json @{ ok = $true; users = $users }
    exit 0
  }

  if ($request.action -eq "get-user") {
    $lookupId = [string]$request.userId
    if (-not $lookupId) {
      Write-Json @{ ok = $false; code = "MISSING_USER_ID"; error = "userId is required" }
      exit 0
    }
    $found = Find-DeviceUser $zk $lookupId
    if (-not $found) {
      Write-Json @{ ok = $false; code = "USER_NOT_FOUND"; error = "Device user $lookupId was not found"; userId = $lookupId }
      exit 0
    }
    $template = Test-AnyTemplate $zk $lookupId
    Write-Json @{
      ok = $true
      userId = $found.userId
      name = $found.name
      privilege = $found.privilege
      enabled = $found.enabled
      hasTemplate = [bool]$template.ok
      templateFingerIndex = $template.fingerIndex
      templateLength = $template.length
      templateMethod = $template.method
    }
    exit 0
  }

  if ($request.action -eq "set-user-enabled") {
    $targetId = [string]$request.userId
    if (-not $targetId) {
      Write-Json @{ ok = $false; code = "MISSING_USER_ID"; error = "userId is required" }
      exit 0
    }
    if ($targetId -eq "999") {
      Write-Json @{ ok = $false; code = "PROTECTED_USER"; error = "Device user 999 is reserved and was not changed" }
      exit 0
    }
    $desired = $true
    if ($null -ne $request.enabled) { $desired = [bool]$request.enabled }
    $before = Find-DeviceUser $zk $targetId
    if (-not $before) {
      Write-Json @{ ok = $false; code = "USER_NOT_FOUND"; error = "Device user $targetId was not found"; userId = $targetId }
      exit 0
    }
    $templateBefore = Test-AnyTemplate $zk $targetId
    $sdkOk = $false
    try {
      $sdkOk = [bool]$zk.SSR_EnableUser(1, $targetId, $desired)
    } catch {
      Write-Json @{
        ok = $false
        code = "ENABLE_USER_EXCEPTION"
        error = $_.Exception.Message
        userId = $targetId
        previousEnabled = [bool]$before.enabled
        desiredEnabled = $desired
        sdkMethod = "SSR_EnableUser"
      }
      exit 0
    }
    if (-not $sdkOk) {
      Write-Json @{
        ok = $false
        code = "ENABLE_USER_FAILED"
        error = "SSR_EnableUser returned false"
        userId = $targetId
        previousEnabled = [bool]$before.enabled
        desiredEnabled = $desired
        sdkMethod = "SSR_EnableUser"
        sdkError = (Last-SdkError $zk)
      }
      exit 0
    }
    try { $zk.RefreshData(1) | Out-Null } catch { }
    $after = Find-DeviceUser $zk $targetId
    $templateAfter = Test-AnyTemplate $zk $targetId
    Write-Json @{
      ok = $true
      userId = $targetId
      previousEnabled = [bool]$before.enabled
      enabled = if ($after) { [bool]$after.enabled } else { $null }
      desiredEnabled = $desired
      sdkMethod = "SSR_EnableUser"
      sdkReturn = $true
      hasTemplateBefore = [bool]$templateBefore.ok
      hasTemplateAfter = [bool]$templateAfter.ok
      templateLengthBefore = $templateBefore.length
      templateLengthAfter = $templateAfter.length
      templateFingerIndex = $templateAfter.fingerIndex
    }
    exit 0
  }

  # --- PoC: export / probe / delete-finger / restore-templates ---
  if ($request.action -eq "probe-templates") {
    $lookupId = [string]$request.userId
    if (-not $lookupId) {
      Write-Json @{ ok = $false; code = "MISSING_USER_ID"; error = "userId is required" }
      exit 0
    }
    if ($lookupId -eq "999") {
      Write-Json @{ ok = $false; code = "PROTECTED_USER"; error = "Device user 999 is reserved" }
      exit 0
    }
    $found = Find-DeviceUser $zk $lookupId
    $fingers = @()
    foreach ($finger in 0..9) {
      $probe = Test-Template $zk $lookupId $finger
      $fingers += @{
        fingerIndex = [int]$finger
        present = [bool]$probe.ok
        length = [int]$probe.length
        method = $probe.method
      }
    }
    Write-Json @{
      ok = $true
      action = "probe-templates"
      userId = $lookupId
      userFound = [bool]$found
      userName = if ($found) { [string]$found.name } else { $null }
      enabled = if ($found) { [bool]$found.enabled } else { $null }
      fingers = $fingers
      presentCount = @($fingers | Where-Object { $_.present }).Count
      sdkMethods = @("GetUserTmpExStr")
    }
    exit 0
  }

  if ($request.action -eq "export-templates") {
    $lookupId = [string]$request.userId
    if (-not $lookupId) {
      Write-Json @{ ok = $false; code = "MISSING_USER_ID"; error = "userId is required" }
      exit 0
    }
    if ($lookupId -eq "999") {
      Write-Json @{ ok = $false; code = "PROTECTED_USER"; error = "Device user 999 is reserved" }
      exit 0
    }
    $found = Find-DeviceUser $zk $lookupId
    if (-not $found) {
      Write-Json @{ ok = $false; code = "USER_NOT_FOUND"; error = "Device user $lookupId was not found"; userId = $lookupId }
      exit 0
    }
    Write-Json @{ progress = "exporting_templates" }
    $exported = @()
    $errors = @()
    foreach ($finger in 0..9) {
      $row = Read-TemplateExStr $zk $lookupId $finger
      if (-not $row.ok) {
        $errors += @{ fingerIndex = [int]$finger; detail = $row.detail }
        continue
      }
      if ($row.present) {
        $exported += @{
          fingerIndex = [int]$row.fingerIndex
          flag = [int]$row.flag
          length = [int]$row.length
          method = [string]$row.method
          template = [string]$row.template
        }
      }
    }
    if ($exported.Count -eq 0) {
      Write-Json @{
        ok = $false
        code = "NO_TEMPLATES"
        error = "No fingerprint templates found for device user $lookupId"
        userId = $lookupId
        userName = [string]$found.name
        readErrors = $errors
        sdkMethods = @("GetUserTmpExStr")
      }
      exit 0
    }
    Write-Json @{
      ok = $true
      action = "export-templates"
      userId = $lookupId
      userName = [string]$found.name
      privilege = [int]$found.privilege
      enabled = [bool]$found.enabled
      templateFormat = "GetUserTmpExStr"
      fingers = $exported
      fingerCount = $exported.Count
      readErrors = $errors
      sdkMethods = @("GetUserTmpExStr")
    }
    exit 0
  }

  if ($request.action -eq "delete-user") {
    $lookupId = [string]$request.userId
    if (-not $lookupId) {
      Write-Json @{ ok = $false; code = "MISSING_USER_ID"; error = "userId is required" }
      exit 0
    }
    if ($lookupId -eq "999") {
      Write-Json @{ ok = $false; code = "PROTECTED_USER"; error = "Device user 999 is reserved" }
      exit 0
    }
    if (-not [bool]$request.confirmDelete) {
      Write-Json @{ ok = $false; code = "CONFIRM_REQUIRED"; error = "confirmDelete must be true" }
      exit 0
    }
    $found = Find-DeviceUser $zk $lookupId
    if (-not $found) {
      Write-Json @{
        ok = $true
        action = "delete-user"
        userId = $lookupId
        alreadyAbsent = $true
        sdkMethod = "SSR_DeleteEnrollData"
      }
      exit 0
    }
    $deleteResult = Remove-DeviceUserEnroll $zk $lookupId
    if (-not $deleteResult.ok) {
      Write-Json @{
        ok = $false
        code = "DELETE_USER_EXCEPTION"
        error = ($deleteResult.error | Out-String).Trim()
        userId = $lookupId
        sdkMethod = $deleteResult.method
      }
      exit 0
    }
    try { $zk.RefreshData(1) | Out-Null } catch { }
    $after = Find-DeviceUser $zk $lookupId
    # backup 11/13 clear templates but may leave the user shell; backup 12 removes the user.
    $templatesGone = -not (Test-AnyTemplate $zk $lookupId).ok
    if ($after -and -not $templatesGone) {
      Write-Json @{
        ok = $false
        code = "DELETE_USER_FAILED"
        error = "Delete did not clear fingerprints for device user $lookupId"
        userId = $lookupId
        stillPresent = [bool]$after
        sdkError = (Last-SdkError $zk)
        sdkMethod = $deleteResult.method
      }
      exit 0
    }
    Write-Json @{
      ok = $true
      action = "delete-user"
      userId = $lookupId
      removed = -not [bool]$after
      fingerprintsCleared = [bool]$templatesGone
      shellRemains = [bool]$after
      sdkMethod = $deleteResult.method
      backupNumber = $deleteResult.backupNumber
    }
    exit 0
  }

  if ($request.action -eq "delete-finger") {
    $lookupId = [string]$request.userId
    $finger = [int]$request.fingerIndex
    if (-not $lookupId) {
      Write-Json @{ ok = $false; code = "MISSING_USER_ID"; error = "userId is required" }
      exit 0
    }
    if ($lookupId -eq "999") {
      Write-Json @{ ok = $false; code = "PROTECTED_USER"; error = "Device user 999 is reserved" }
      exit 0
    }
    if ($finger -lt 0 -or $finger -gt 9) {
      Write-Json @{ ok = $false; code = "INVALID_FINGER"; error = "fingerIndex must be 0..9" }
      exit 0
    }
    if (-not [bool]$request.confirmDelete) {
      Write-Json @{ ok = $false; code = "CONFIRM_REQUIRED"; error = "confirmDelete must be true" }
      exit 0
    }
    $found = Find-DeviceUser $zk $lookupId
    if (-not $found) {
      Write-Json @{ ok = $false; code = "USER_NOT_FOUND"; error = "Device user $lookupId was not found"; userId = $lookupId }
      exit 0
    }
    $before = Test-Template $zk $lookupId $finger
    $cleared = $false
    try {
      # Verified: SSR_DelUserTmp(machine, enrollNumber BSTR, fingerIndex)
      $cleared = [bool]$zk.SSR_DelUserTmp(1, [string]$lookupId, [int]$finger)
    } catch {
      Write-Json @{
        ok = $false
        code = "DELETE_FINGER_EXCEPTION"
        error = $_.Exception.Message
        userId = $lookupId
        fingerIndex = $finger
        sdkMethod = "SSR_DelUserTmp"
      }
      exit 0
    }
    if (-not $cleared) {
      Write-Json @{
        ok = $false
        code = "DELETE_FINGER_FAILED"
        error = "SSR_DelUserTmp returned false"
        userId = $lookupId
        fingerIndex = $finger
        sdkMethod = "SSR_DelUserTmp"
        sdkError = (Last-SdkError $zk)
        templatePresentBefore = [bool]$before.ok
      }
      exit 0
    }
    try { $zk.RefreshData(1) | Out-Null } catch { }
    $after = Test-Template $zk $lookupId $finger
    $userAfter = Find-DeviceUser $zk $lookupId
    if ($after.ok) {
      Write-Json @{
        ok = $false
        code = "DELETE_NOT_VERIFIED"
        error = "Template still present after SSR_DelUserTmp"
        userId = $lookupId
        fingerIndex = $finger
        templatePresentAfter = $true
        templateLengthAfter = [int]$after.length
        userStillPresent = [bool]$userAfter
        sdkMethod = "SSR_DelUserTmp"
      }
      exit 0
    }
    Write-Json @{
      ok = $true
      action = "delete-finger"
      userId = $lookupId
      fingerIndex = $finger
      templatePresentBefore = [bool]$before.ok
      templateLengthBefore = [int]$before.length
      templatePresentAfter = $false
      userStillPresent = [bool]$userAfter
      userName = if ($userAfter) { [string]$userAfter.name } else { $null }
      sdkMethod = "SSR_DelUserTmp"
      sdkMethods = @("SSR_DelUserTmp", "GetUserTmpExStr")
    }
    exit 0
  }

  if ($request.action -eq "restore-templates") {
    $lookupId = [string]$request.userId
    if (-not $lookupId) {
      Write-Json @{ ok = $false; code = "MISSING_USER_ID"; error = "userId is required" }
      exit 0
    }
    if ($lookupId -eq "999") {
      Write-Json @{ ok = $false; code = "PROTECTED_USER"; error = "Device user 999 is reserved" }
      exit 0
    }
    $fingers = @($request.fingers)
    if ($fingers.Count -eq 0) {
      Write-Json @{ ok = $false; code = "MISSING_TEMPLATES"; error = "fingers array is required" }
      exit 0
    }
    $name = [string]$request.name
    if (-not $name) { $name = "POC" }
    if ($name.Length -gt 24) { $name = $name.Substring(0, 24) }

    Write-Json @{ progress = "restoring_templates" }
    $setOk = $false
    try {
      $setOk = [bool]$zk.SSR_SetUserInfo(1, [string]$lookupId, $name, "", 0, $true)
    } catch {
      Write-Json @{
        ok = $false
        code = "SET_USER_EXCEPTION"
        error = $_.Exception.Message
        userId = $lookupId
        sdkMethod = "SSR_SetUserInfo"
      }
      exit 0
    }
    if (-not $setOk) {
      Write-Json @{
        ok = $false
        code = "SET_USER_FAILED"
        error = "SSR_SetUserInfo failed"
        userId = $lookupId
        sdkMethod = "SSR_SetUserInfo"
        sdkError = (Last-SdkError $zk)
      }
      exit 0
    }
    try { $zk.RefreshData(1) | Out-Null } catch { }

    $restored = @()
    $failed = @()
    foreach ($item in $fingers) {
      $finger = [int]$item.fingerIndex
      $flag = 1
      if ($null -ne $item.flag) { $flag = [int]$item.flag }
      $template = [string]$item.template
      if ($finger -lt 0 -or $finger -gt 9 -or -not $template) {
        $failed += @{ fingerIndex = $finger; error = "invalid finger payload" }
        continue
      }
      $writeOk = $false
      try {
        # Verified (iFace / ZKEMSDK Ex docs):
        # SetUserTmpExStr(machine, enrollNumber BSTR, fingerIndex, Flag, TmpData BSTR)
        $writeOk = [bool]$zk.SetUserTmpExStr(1, [string]$lookupId, [int]$finger, [int]$flag, [string]$template)
      } catch {
        $failed += @{ fingerIndex = $finger; error = $_.Exception.Message; sdkMethod = "SetUserTmpExStr" }
        continue
      }
      if (-not $writeOk) {
        $failed += @{
          fingerIndex = $finger
          error = "SetUserTmpExStr returned false"
          sdkError = (Last-SdkError $zk)
          sdkMethod = "SetUserTmpExStr"
        }
        continue
      }
      $restored += @{ fingerIndex = $finger; flag = $flag; length = $template.Length }
    }
    try { $zk.RefreshData(1) | Out-Null } catch { }

    $verified = @()
    foreach ($item in $restored) {
      $probe = Test-Template $zk $lookupId ([int]$item.fingerIndex)
      $verified += @{
        fingerIndex = [int]$item.fingerIndex
        present = [bool]$probe.ok
        length = [int]$probe.length
        method = $probe.method
      }
    }
    $allPresent = ($verified.Count -gt 0) -and (@($verified | Where-Object { -not $_.present }).Count -eq 0)
    if ($failed.Count -gt 0 -or -not $allPresent) {
      Write-Json @{
        ok = $false
        code = "RESTORE_INCOMPLETE"
        error = "One or more templates failed to restore or verify"
        userId = $lookupId
        restored = $restored
        verified = $verified
        failed = $failed
        sdkMethods = @("SSR_SetUserInfo", "SetUserTmpExStr", "GetUserTmpExStr")
      }
      exit 0
    }
    Write-Json @{
      ok = $true
      action = "restore-templates"
      userId = $lookupId
      userName = $name
      restored = $restored
      verified = $verified
      failed = @()
      sdkMethods = @("SSR_SetUserInfo", "SetUserTmpExStr", "GetUserTmpExStr")
    }
    exit 0
  }

  $userId = [string]$request.userId
  if ($userId -eq "999") {
    Write-Json @{ ok = $false; code = "PROTECTED_USER"; error = "Device user 999 is reserved and was not changed" }
    exit 0
  }

  # Re-enroll an EXISTING device user on one finger only.
  # Never deletes the user. Never uses SetUserTmpEx. Never touches other fingers intentionally.
  if ($request.action -eq "reenroll") {
    $finger = [int]$request.fingerIndex
    if ($null -eq $request.fingerIndex) { $finger = 0 }
    if ($finger -lt 0 -or $finger -gt 9) {
      Write-Json @{ ok = $false; code = "INVALID_FINGER"; error = "fingerIndex must be 0..9"; deviceUserId = $userId }
      exit 0
    }

    $beforeUser = Find-DeviceUser $zk $userId
    if (-not $beforeUser) {
      Write-Json @{ ok = $false; code = "USER_NOT_FOUND"; error = "Device user $userId was not found"; userId = $userId }
      exit 0
    }

    $beforeFingers = @{}
    foreach ($f in 0..9) {
      $probe = Test-Template $zk $userId $f
      $beforeFingers[[string]$f] = @{
        present = [bool]$probe.ok
        length = [int]$probe.length
        method = $probe.method
      }
    }

    $name = [string]$request.name
    if (-not $name) { $name = [string]$beforeUser.name }
    if ($name.Length -gt 24) { $name = $name.Substring(0, 24) }

    # Preserve/refresh account with Privilege 0; do not delete the user.
    $setOk = [bool]$zk.SSR_SetUserInfo(1, $userId, $name, "", 0, $true)
    if (-not $setOk) {
      Write-Json @{
        ok = $false
        code = "SET_USER_FAILED"
        error = "SSR_SetUserInfo failed"
        sdkError = (Last-SdkError $zk)
        deviceUserId = $userId
        userDeleted = $false
      }
      exit 0
    }
    try { $zk.RefreshData(1) | Out-Null } catch { }

    # Clear ONLY the target finger so StartEnrollEx can capture a fresh template.
    # Never SSR_DeleteEnrollData (that would remove the whole user).
    if ([bool]$beforeFingers[[string]$finger].present) {
      $cleared = $false
      try {
        $cleared = [bool]$zk.SSR_DelUserTmp(1, [string]$userId, [int]$finger)
      } catch {
        $cleared = $false
      }
      if (-not $cleared) {
        Write-Json @{
          ok = $false
          code = "CLEAR_FINGER_FAILED"
          error = "SSR_DelUserTmp failed for finger $finger. User $userId was NOT deleted."
          sdkError = (Last-SdkError $zk)
          deviceUserId = $userId
          fingerIndex = $finger
          userDeleted = $false
        }
        exit 0
      }
      try { $zk.RefreshData(1) | Out-Null } catch { }
      $clearedProbe = Test-Template $zk $userId $finger
      if ($clearedProbe.ok) {
        Write-Json @{
          ok = $false
          code = "CLEAR_FINGER_NOT_EMPTY"
          error = "Finger $finger still has a template after SSR_DelUserTmp. Aborting without StartEnrollEx."
          deviceUserId = $userId
          fingerIndex = $finger
          userDeleted = $false
          templateLength = $clearedProbe.length
        }
        exit 0
      }
    }

    try { $zk.RegEvent(1, 8) | Out-Null } catch { }

    $started = [bool]$zk.StartEnrollEx($userId, $finger, 1)
    if (-not $started) {
      Write-Json @{
        ok = $false
        code = "ENROLL_START_FAILED"
        error = "StartEnrollEx failed"
        sdkError = (Last-SdkError $zk)
        deviceUserId = $userId
        fingerIndex = $finger
        userDeleted = $false
      }
      exit 0
    }

    Write-Json @{ progress = "waiting_for_finger"; deviceUserId = $userId; fingerIndex = $finger }
    $deadline = (Get-Date).AddSeconds([int]$request.timeoutSeconds)
    $verified = $null
    $templateSeenBeforeWait = [bool]$beforeFingers[[string]$finger].present
    $baselineLength = [int]$beforeFingers[[string]$finger].length
    while ((Get-Date) -lt $deadline) {
      Start-Sleep -Milliseconds 1000
      $verified = Test-Template $zk $userId $finger
      if ($verified.ok) {
        # If a template already existed, wait until length changes or a fresh capture is confirmed
        # by requiring at least one successful poll after StartEnrollEx (device may rewrite same length).
        # Accept as soon as present; operator must place finger for StartEnrollEx to finish.
        break
      }
      if ($request.cancelFile -and (Test-Path -LiteralPath $request.cancelFile)) {
        Write-Json @{
          ok = $false
          code = "CANCELLED"
          error = "Enrollment was cancelled"
          deviceUserId = $userId
          fingerIndex = $finger
          userDeleted = $false
        }
        exit 0
      }
    }

    if (-not $verified -or -not $verified.ok) {
      Write-Json @{ progress = "processing" }
      $verified = Test-Template $zk $userId $finger
    }

    $afterUser = Find-DeviceUser $zk $userId
    $afterFingers = @{}
    $otherFingersChanged = @()
    foreach ($f in 0..9) {
      $probe = Test-Template $zk $userId $f
      $afterFingers[[string]$f] = @{
        present = [bool]$probe.ok
        length = [int]$probe.length
        method = $probe.method
      }
      if ($f -ne $finger) {
        $beforeLen = [int]$beforeFingers[[string]$f].length
        $afterLen = [int]$probe.length
        $beforePresent = [bool]$beforeFingers[[string]$f].present
        $afterPresent = [bool]$probe.ok
        if (($beforeLen -ne $afterLen) -or ($beforePresent -ne $afterPresent)) {
          $otherFingersChanged += $f
        }
      }
    }

    if (-not $verified.ok) {
      Write-Json @{
        ok = $false
        code = "TEMPLATE_NOT_VERIFIED"
        error = "The fingerprint template was not found after enrollment. Device user $userId was NOT deleted."
        deviceUserId = $userId
        fingerIndex = $finger
        userDeleted = $false
        otherFingersChanged = $otherFingersChanged
        beforeFinger0Length = $baselineLength
        sdkError = (Last-SdkError $zk)
      }
      exit 0
    }

    if ($otherFingersChanged.Count -gt 0) {
      Write-Json @{
        ok = $false
        code = "OTHER_FINGERS_CHANGED"
        error = "Enrollment appeared to change fingers other than $finger. Reporting failure; user was NOT deleted."
        deviceUserId = $userId
        fingerIndex = $finger
        userDeleted = $false
        otherFingersChanged = $otherFingersChanged
        templateLength = $verified.length
        templateMethod = $verified.method
      }
      exit 0
    }

    Write-Json @{
      ok = $true
      action = "reenroll"
      deviceUserId = $userId
      fingerIndex = $finger
      templateLength = $verified.length
      templateMethod = $verified.method
      templatePresentBefore = $templateSeenBeforeWait
      templateLengthBefore = $baselineLength
      userDeleted = $false
      userEnabled = if ($afterUser) { [bool]$afterUser.enabled } else { $null }
      userName = if ($afterUser) { [string]$afterUser.name } else { $null }
      otherFingersUnchanged = $true
      otherFingersChanged = @()
      beforeFingers = $beforeFingers
      afterFingers = $afterFingers
      sdkMethods = @("SSR_SetUserInfo", "StartEnrollEx", "GetUserTmpExStr")
    }
    exit 0
  }

  $existing = Read-DeviceUserIds $zk
  foreach ($id in $existing) {
    if ([string]$id -eq $userId) {
      Write-Json @{ ok = $false; code = "DEVICE_USER_EXISTS"; error = "Device user $userId already exists and was not overwritten" }
      exit 0
    }
  }

  $name = [string]$request.name
  if ($name.Length -gt 24) { $name = $name.Substring(0, 24) }
  $created = [bool]$zk.SSR_SetUserInfo(1, $userId, $name, "", 0, $true)
  if (-not $created) {
    Write-Json @{ ok = $false; code = "SET_USER_FAILED"; error = "SSR_SetUserInfo failed"; sdkError = (Last-SdkError $zk) }
    exit 0
  }
  $createdUser = $true
  try { $zk.RefreshData(1) | Out-Null } catch { }
  try { $zk.RegEvent(1, 8) | Out-Null } catch { }

  $finger = [int]$request.fingerIndex
  $started = [bool]$zk.StartEnrollEx($userId, $finger, 1)
  if (-not $started) {
    $removed = Remove-CreatedUser $zk
    Write-Json @{ ok = $false; code = "ENROLL_START_FAILED"; error = "StartEnrollEx failed"; sdkError = (Last-SdkError $zk); deviceUserId = $userId; deviceUserRemoved = [bool]$removed }
    exit 0
  }

  Write-Json @{ progress = "waiting_for_finger" }
  $deadline = (Get-Date).AddSeconds([int]$request.timeoutSeconds)
  $verified = $null
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 1000
    $verified = Test-Template $zk $userId $finger
    if ($verified.ok) { break }
    if ($request.cancelFile -and (Test-Path -LiteralPath $request.cancelFile)) {
      $removed = Remove-CreatedUser $zk
      Write-Json @{ ok = $false; code = "CANCELLED"; error = "Enrollment was cancelled"; deviceUserId = $userId; deviceUserRemoved = [bool]$removed }
      exit 0
    }
  }

  if (-not $verified -or -not $verified.ok) {
    Write-Json @{ progress = "processing" }
    $verified = Test-Template $zk $userId $finger
  }

  if ($verified.ok) {
    Write-Json @{
      ok = $true
      deviceUserId = $userId
      fingerIndex = $finger
      templateLength = $verified.length
      templateMethod = $verified.method
    }
    $createdUser = $false
    exit 0
  }

  $removed = Remove-CreatedUser $zk
  $message = "The fingerprint template was not found after enrollment"
  if (-not $removed) {
    $message = "$message. Device user $userId is still on the device and was not deleted."
  }
  Write-Json @{
    ok = $false
    code = "TEMPLATE_NOT_VERIFIED"
    error = $message
    deviceUserId = $userId
    deviceUserRemoved = [bool]$removed
    sdkError = (Last-SdkError $zk)
  }
} catch {
  Write-Json @{ ok = $false; code = "SDK_WORKER_ERROR"; error = $_.Exception.Message }
} finally {
  if ($script:createdUser -and $zk -and $connected) {
    try { Remove-CreatedUser $zk | Out-Null } catch { }
  }
  if ($zk) { Restore-Device $zk $connected }
}
