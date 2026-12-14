# Sample only the disposable Firefox started by WebDriver, in MiB and CPU seconds.
param([int]$BrowserPid)
$ErrorActionPreference = 'Stop'
$root = Get-Process -Id $BrowserPid
if ($root.ProcessName -ne 'firefox') { throw 'Expected a Firefox test process' }
$last = @{}
$elapsedCpu = 0.0
while (!$root.HasExited) {
    $members = @(Get-Process -Name firefox -ErrorAction SilentlyContinue | Where-Object {
        $_.Id -eq $BrowserPid -or $_.Parent.Id -eq $BrowserPid
    })
    $privateBytes = 0L
    $workingSet = 0L
    foreach ($process in $members) {
        if ($process.HasExited) { continue }
        $cpuTime = $process.TotalProcessorTime.TotalSeconds
        if ($last.ContainsKey($process.Id)) {
            $elapsedCpu += [Math]::Max(0.0, [double]($cpuTime - $last[$process.Id]))
        } else {
            $elapsedCpu += $cpuTime
        }
        $last[$process.Id] = $cpuTime
        $privateBytes += $process.PrivateMemorySize64
        $workingSet += $process.WorkingSet64
    }
    [pscustomobject]@{
        t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        cpu = $elapsedCpu
        private = $privateBytes / 1MB
        working = $workingSet / 1MB
        n = $members.Count
        cores = [Environment]::ProcessorCount
    } | ConvertTo-Json -Compress
    Start-Sleep -Milliseconds 200
}
