import type { LucideIcon } from 'lucide-react'
import {
  ArrowLeftRight,
  AtSign,
  Bot,
  ClipboardList,
  Coffee,
  Crosshair,
  DatabaseBackup,
  DoorOpen,
  Fish,
  Gamepad2,
  HardHat,
  House,
  MessageSquareHeart,
  Mic,
  Music,
  Radio,
  Send,
  Target,
  Terminal,
  Timer,
  UserCheck,
  Wrench,
} from 'lucide-react'

type NavGroupId = 'presence' | 'automation' | 'system'

export interface NavItem {
  title: string
  path: string
  icon: LucideIcon
  /** Short copy used by hub cards, search matching and placeholder pages. */
  description?: string
  group?: NavGroupId
  children?: NavItem[]
}

interface NavGroup {
  id: NavGroupId
  label: string
  items: NavItem[]
}

const RICH_PRESENCE_ITEM: NavItem = {
  title: 'Rich Presence',
  path: '/commands/rpc',
  icon: Gamepad2,
  group: 'presence',
  description: 'Set custom presence details, assets, buttons and presets.',
}

export const NAV_ITEMS: NavItem[] = [
  {
    title: 'Home',
    path: '/',
    icon: House,
    description: 'Overview, presence status, latency and activity logs.',
  },
  {
    title: 'Commands',
    path: '/commands',
    icon: Terminal,
    description: 'Automation modules, presence, reactions, schedulers and recorder.',
    children: [
      {
        title: 'Rich Presence',
        path: '/commands/rpc',
        icon: Gamepad2,
        description: 'Set custom presence details, assets, buttons and presets.',
      },
      {
        title: 'Reaction',
        path: '/commands/reaction',
        icon: MessageSquareHeart,
        description: 'Automatically react to messages using configurable rules.',
      },
      {
        title: 'Mirror',
        path: '/commands/mirror',
        icon: ArrowLeftRight,
        description: 'Mirror messages between channels with webhook support.',
      },
      {
        title: 'Clipboard',
        path: '/commands/clipboard',
        icon: ClipboardList,
        description: 'Map message triggers to canned responses.',
      },
      {
        title: 'Auto Message',
        path: '/commands/auto-msg',
        icon: Send,
        description: 'Send recurring messages to a channel on an interval.',
      },
      {
        title: 'Timed Message',
        path: '/commands/timed-msg',
        icon: Timer,
        description: 'Schedule one-off messages for a specific time.',
      },
      {
        title: 'Allowed Users',
        path: '/commands/allowed',
        icon: UserCheck,
        description: 'Manage the whitelist of users commands respond to.',
      },
      {
        title: 'Welcomer',
        path: '/commands/welcomer',
        icon: DoorOpen,
        description: 'Greet new members with text or image cards.',
      },
      {
        title: 'Recorder',
        path: '/commands/recorder',
        icon: Mic,
        description: 'Record voice channels and replay saved captures.',
      },
    ],
  },
  RICH_PRESENCE_ITEM,
  {
    title: 'Stream Badge',
    path: '/stream',
    icon: Radio,
    group: 'presence',
    description: 'Stream 24/7 Go Live or camera badge in a voice channel.',
  },
  {
    title: 'AFK',
    path: '/afk',
    icon: Coffee,
    group: 'presence',
    description: 'Toggle away status, auto-reply message and mention logs.',
  },
  {
    title: 'Sniper',
    path: '/sniper',
    icon: Crosshair,
    group: 'presence',
    description: 'Capture deleted messages, edits and ghost pings in real time.',
  },
  {
    title: 'Music',
    path: '/music',
    icon: Music,
    group: 'automation',
    description: 'Lavalink music player, queue controls and saved playlists.',
  },
  {
    title: 'Quests',
    path: '/quest',
    icon: Target,
    group: 'automation',
    description: 'Auto-enroll and complete active Discord quests.',
  },
  {
    title: 'Farming',
    path: '/farming',
    icon: Fish,
    group: 'automation',
    description: 'Virtual Fisher & OwO Bot with anti-24/7 breaks and CAPTCHA pause.',
  },
  {
    title: 'Usernames',
    path: '/usernames',
    icon: AtSign,
    group: 'automation',
    description: 'Monitor Discord username availability with 4-letter random queue generator.',
  },
  {
    title: 'AI Chat',
    path: '/ai',
    icon: Bot,
    group: 'system',
    description: 'Configure AI assistant model, persona and channel replies.',
  },
  {
    title: 'Server Cloner',
    path: '/server-cloner',
    icon: DatabaseBackup,
    group: 'system',
    description: 'Clone server roles, categories and channels.',
  },
  {
    title: 'Worker',
    path: '/worker',
    icon: HardHat,
    group: 'system',
    description: 'Inspect embedded or remote rendering worker status.',
  },
  {
    title: 'Ops',
    path: '/ops',
    icon: Wrench,
    group: 'system',
    description: 'System health, storage diagnostics and backups.',
  },
]

export const NAV_GROUPS: NavGroup[] = [
  {
    id: 'presence',
    label: 'Presence',
    items: NAV_ITEMS.filter((item) => item.group === 'presence'),
  },
  {
    id: 'automation',
    label: 'Media & Automation',
    items: NAV_ITEMS.filter((item) => item.group === 'automation'),
  },
  {
    id: 'system',
    label: 'Tools & System',
    items: NAV_ITEMS.filter((item) => item.group === 'system'),
  },
]

const FLAT_ITEMS: Map<string, NavItem> = (() => {
  const map = new Map<string, NavItem>()
  // Register children first so promoted top-level entries (e.g. Rich Presence)
  // take precedence when resolving titles and group membership.
  for (const item of NAV_ITEMS) {
    for (const child of item.children ?? []) map.set(child.path, child)
  }
  for (const item of NAV_ITEMS) {
    map.set(item.path, item)
  }
  return map
})()

/**
 * Longest-prefix match used to label the topbar for nested routes
 * that have no exact nav entry of their own.
 */
export function findActiveNav(pathname: string): NavItem | undefined {
  let best: NavItem | undefined
  let bestLength = -1
  for (const item of FLAT_ITEMS.values()) {
    const isMatch =
      item.path === '/'
        ? pathname === '/'
        : pathname === item.path || pathname.startsWith(`${item.path}/`)
    if (isMatch && item.path.length > bestLength) {
      best = item
      bestLength = item.path.length
    }
  }
  return best
}
