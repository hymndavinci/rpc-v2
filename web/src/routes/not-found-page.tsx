import { Link } from 'react-router-dom'
import { CircleSlashIcon } from 'lucide-react'

import { PagePlaceholder } from '@/components/layout/page-placeholder'
import { Button } from '@/components/ui/button'

export function NotFoundPage() {
  return (
    <PagePlaceholder
      title="Page not found"
      description="The address does not match any section of the dashboard."
      icon={CircleSlashIcon}
      action={
        <Button asChild variant="outline">
          <Link to="/">Back to home</Link>
        </Button>
      }
    />
  )
}
