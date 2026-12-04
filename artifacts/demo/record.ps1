# Records the demo (replay mode, 1280x720), scene lengths driven by the narration timing, and writes scene start offsets.
# Run with the replay server on :5199 and narration in artifacts/voice-me/timing.json.
$root = Split-Path $PSScriptRoot -Parent | Split-Path -Parent
$p = $PSScriptRoot
$t = Get-Content "$root\artifacts\voice-me\timing.json" | ConvertFrom-Json
$s = "-s=demo"
function Eval($js) { playwright-cli $s eval $js | Out-Null }
playwright-cli $s open http://127.0.0.1:5199/ | Out-Null
playwright-cli $s resize 1280 720 | Out-Null
playwright-cli $s goto http://127.0.0.1:5199/ | Out-Null
Start-Sleep 2
playwright-cli $s video-start "$p\raw.webm" --size 1280x720 --fps 30 | Out-Null
$t0 = Get-Date
$off = @{}
function Scene($id, $action) {
  $script:off[$id] = [math]::Round(((Get-Date) - $t0).TotalSeconds, 2)
  if ($action) { & $action }
  $left = $t.$id + 0.7 - (((Get-Date) - $t0).TotalSeconds - $script:off[$id])
  if ($left -gt 0) { Start-Sleep -Milliseconds ([int]($left * 1000)) }
}
Scene 's1' { }
Scene 's2' { Eval "document.getElementById('sample').click()" }
Scene 's3' { }
Scene 's4' { Eval "window.scrollTo({top: 380, behavior: 'smooth'})" }
Scene 's5' { Eval "document.querySelector('.grp.burn').scrollIntoView({behavior:'smooth'})" }
Scene 's6' {
  Eval "(()=>{const cb=document.querySelector('input[data-k=burn]'); cb.click()})()"
  Start-Sleep 2
  Eval "document.getElementById('bc').focus()"
  playwright-cli $s type "BURN" | Out-Null
}
Scene 's7' { Eval "(()=>{const d=document.querySelector('details.src'); d.open=true; window.scrollTo({top: d.getBoundingClientRect().top + scrollY - 120, behavior:'smooth'})})()" }
Scene 's8' { Eval "window.scrollTo({top: 0, behavior: 'smooth'})" }
playwright-cli $s video-stop | Out-Null
playwright-cli $s close | Out-Null
$off | ConvertTo-Json | Set-Content "$p\offsets.json"
Get-Content "$p\offsets.json"
