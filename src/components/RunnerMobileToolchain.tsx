import type { Runner } from '../api/types'
import { Badge } from './ui'

const VERSION_LABELS: Record<string, string> = {
  macos: 'macOS',
  arch: 'Architecture',
  xcode: 'Xcode',
  ios_runtimes: 'iOS simulator runtimes',
  cocoapods: 'CocoaPods',
  flutter: 'Flutter (default)',
  flutter_installed: 'Flutter versions installed',
  dart: 'Dart',
  java: 'Java',
  android_cmdline_tools: 'Android command-line tools',
  android_platform_tools: 'Android platform-tools',
  android_emulator: 'Android emulator',
  android_platforms: 'Android platforms (API)',
  android_build_tools: 'Android build-tools',
  android_system_images: 'Android system images',
  android_home: 'Android SDK path',
  java_home: 'Java home',
}

const VERSION_ORDER = Object.keys(VERSION_LABELS)

function versionLabel(name: string): string {
  return Object.hasOwn(VERSION_LABELS, name) ? VERSION_LABELS[name] : name
}

export function RunnerMobileToolchain({ capabilities }: { capabilities: Runner['capabilities'] }) {
  const checks = Object.entries(capabilities.tool_checks ?? {})
  const versions = Object.entries(capabilities.tool_versions ?? {}).sort(([left], [right]) => {
    const leftIndex = VERSION_ORDER.indexOf(left)
    const rightIndex = VERSION_ORDER.indexOf(right)
    if (leftIndex < 0 && rightIndex < 0) return 0
    if (leftIndex < 0) return 1
    if (rightIndex < 0) return -1
    return leftIndex - rightIndex
  })

  return (
    <section className="runner-toolchain" aria-labelledby="runner-toolchain-title">
      <h3 id="runner-toolchain-title">Mobile toolchain</h3>
      <p>
        <strong>Capabilities:</strong>{' '}
        {capabilities.tools?.length ? capabilities.tools.join(', ') : <span className="muted">none reported</span>}
      </p>
      <h4>Checks</h4>
      {checks.length ? (
        <ul className="plain runner-toolchain__checks">
          {checks.map(([name, state]) => (
            <li key={name}><span>{name}</span> <Badge value={state} /></li>
          ))}
        </ul>
      ) : <p className="muted">none reported</p>}
      <h4 id="runner-toolchain-versions">Versions</h4>
      {versions.length ? (
        <table className="runner-toolchain__versions" aria-labelledby="runner-toolchain-versions">
          <tbody>
            {versions.map(([name, value]) => (
              <tr key={name}>
                <th scope="row">{versionLabel(name)}</th>
                <td>
                  <ul className="plain">
                    {value.split(',').map((part, index) => {
                      const trimmed = part.trim()
                      return <li key={`${index}-${trimmed}`}>{trimmed}</li>
                    })}
                  </ul>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">none reported</p>}
    </section>
  )
}
