import Link from 'next/link'
import { Layers3 } from 'lucide-react'
import type { ReactNode } from 'react'
import style from './account.module.css'

export { style }
export type PageQuery = Promise<Record<string, string | string[] | undefined>>
export function queryValue(value: string | string[] | undefined) {
  return typeof value === 'string' ? value : ''
}
export function AccountShell({
  title,
  subtitle,
  workspace,
  children,
}: {
  title: string
  subtitle?: string
  workspace?: boolean
  children: ReactNode
}) {
  return (
    <main className={style.frame}>
      <div className={workspace ? style.wide : style.narrow}>
        <header className={style.header}>
          <Link href="/" className={style.logo}>
            <span aria-hidden="true">
              <Layers3 size={20} />
            </span>{' '}
            Relay
          </Link>
          {workspace && (
            <nav>
              <Link href="/">Inbox</Link>
              <Link href="/organizations">Workspaces</Link>
              <Link href="/team">Team</Link>
              <Link href="/audit">Audit</Link>
              <Link href="/logout">Sign out</Link>
            </nav>
          )}
        </header>
        <h1>{title}</h1>
        {subtitle && <p className={style.subtitle}>{subtitle}</p>}
        {children}
      </div>
    </main>
  )
}
export function ErrorNotice({ text }: { text?: string }) {
  return text ? (
    <p role="alert" className={style.error}>
      {text}
    </p>
  ) : null
}
