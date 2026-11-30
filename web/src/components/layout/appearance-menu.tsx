import { CheckIcon, MonitorIcon, MoonIcon, PaletteIcon, SunIcon } from 'lucide-react'
import { Dropdown, Header, buttonVariants } from '@heroui/react'

import { setTheme, useThemePreference } from '@/hooks/use-theme'
import { setBackgroundAction, useBackground } from '@/hooks/use-background'
import { BACKGROUNDS, type BackgroundId, type ThemePreference } from '@/lib/theme'
import { cn } from '@/lib/utils'

const THEME_OPTIONS: {
  id: ThemePreference
  label: string
  icon: typeof SunIcon
}[] = [
  { id: 'light', label: 'Light', icon: SunIcon },
  { id: 'dark', label: 'Dark', icon: MoonIcon },
  { id: 'system', label: 'System', icon: MonitorIcon },
]

const SWATCH_STYLES: Record<BackgroundId, React.CSSProperties> = {
  plain: {},
  dots: {
    backgroundImage:
      'radial-gradient(color-mix(in srgb, var(--foreground) 30%, transparent) 1px, transparent 1px)',
    backgroundSize: '5px 5px',
  },
  grid: {
    backgroundImage:
      'linear-gradient(color-mix(in srgb, var(--foreground) 25%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--foreground) 25%, transparent) 1px, transparent 1px)',
    backgroundSize: '6px 6px',
  },
  stripes: {
    backgroundImage:
      'repeating-linear-gradient(-45deg, color-mix(in srgb, var(--foreground) 20%, transparent) 0 1px, transparent 1px 5px)',
  },
  wash: {
    backgroundImage:
      'radial-gradient(10px 8px at 20% 15%, color-mix(in srgb, var(--primary) 35%, transparent), transparent 70%), radial-gradient(10px 8px at 85% 90%, color-mix(in srgb, var(--chart-2) 40%, transparent), transparent 70%)',
  },
}

/** Combined appearance menu: color theme (Light/Dark/System) + page background pattern. */
export function AppearanceMenu() {
  const preference = useThemePreference()
  const background = useBackground()

  return (
    <Dropdown>
      <Dropdown.Trigger
        className={buttonVariants({ variant: 'ghost', size: 'md', isIconOnly: true })}
        aria-label="Appearance settings"
      >
        <PaletteIcon aria-hidden="true" />
      </Dropdown.Trigger>
      <Dropdown.Popover placement="bottom end" className="min-w-52">
        <Dropdown.Menu>
          <Dropdown.Section>
            <Header>Theme</Header>
            {THEME_OPTIONS.map((option) => {
              const Icon = option.icon
              return (
                <Dropdown.Item
                  key={option.id}
                  id={`theme-${option.id}`}
                  textValue={option.label}
                  onAction={() => setTheme(option.id)}
                >
                  <CheckIcon
                    aria-hidden="true"
                    className={cn(
                      'size-3.5 shrink-0',
                      preference !== option.id && 'opacity-0',
                    )}
                  />
                  <span className="flex-1">{option.label}</span>
                  <Icon
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                </Dropdown.Item>
              )
            })}
          </Dropdown.Section>

          <Dropdown.Section>
            <Header>Background</Header>
            {BACKGROUNDS.map((option) => (
              <Dropdown.Item
                key={option.id}
                id={`background-${option.id}`}
                textValue={option.label}
                onAction={() => setBackgroundAction(option.id)}
              >
                <CheckIcon
                  aria-hidden="true"
                  className={cn(
                    'size-3.5 shrink-0',
                    background !== option.id && 'opacity-0',
                  )}
                />
                <span className="max-w-28 truncate">{option.label}</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'ml-auto size-4 shrink-0 rounded-sm border border-border bg-background',
                  )}
                  style={SWATCH_STYLES[option.id]}
                />
              </Dropdown.Item>
            ))}
          </Dropdown.Section>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}
