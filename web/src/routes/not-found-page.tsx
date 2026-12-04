import { Link } from 'react-router-dom'
import { ArrowLeftIcon, CircleSlashIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

export function NotFoundPage() {
  return (
    <div className="mx-auto mt-8 flex max-w-md justify-center sm:mt-14">
      <Card className="w-full">
        <CardContent className="flex flex-col items-start gap-4 p-6">
          <span className="inline-flex items-center gap-1.5 rounded-[3px] border border-border bg-secondary px-2 py-0.5 font-mono text-xs font-medium text-muted-foreground tabular-nums">
            <CircleSlashIcon aria-hidden="true" className="size-3.5" />
            404
          </span>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-foreground">
              Page not found
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              The address does not match any section of the dashboard.
            </p>
          </div>
          <Button asChild size="sm" className="mt-1">
            <Link to="/">
              <ArrowLeftIcon aria-hidden="true" className="size-4" />
              Back to home
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
