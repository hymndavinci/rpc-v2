import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { PageHeader } from '@/components/commands/page-header'
import { WorkerHealthCard } from '@/components/worker/health-card'
import { JobsToolbar } from '@/components/worker/jobs-toolbar'
import { JobsTable } from '@/components/worker/jobs-table'
import { JobDetailDialog } from '@/components/worker/job-detail-dialog'
import { Badge } from '@/components/ui/badge'
import {
  useWorkerHealth,
  useWorkerJobs,
  type WorkerJob,
  type WorkerJobFilters,
} from '@/api/worker'

const EMPTY_FILTERS: WorkerJobFilters = { status: '', type: '' }

export function WorkerPage() {
  const queryClient = useQueryClient()
  const [filters, setFilters] = useState<WorkerJobFilters>(EMPTY_FILTERS)
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null)

  const healthQuery = useWorkerHealth()
  const workerHealthy = healthQuery.data?.state === 'healthy'
  const jobsQuery = useWorkerJobs(filters, workerHealthy)

  const validJobs = useMemo(
    () =>
      (jobsQuery.data?.jobs ?? []).filter(
        (job): job is WorkerJob =>
          job !== null &&
          typeof job === 'object' &&
          job.id !== undefined &&
          job.id !== null &&
          job.id !== '',
      ),
    [jobsQuery.data],
  )

  const hasFilters = filters.status !== '' || filters.type !== ''

  const cachedUnfilteredCount = hasFilters
    ? queryClient.getQueryData<{ jobs?: WorkerJob[] }>([
        'worker',
        'jobs',
        'list',
        EMPTY_FILTERS,
      ])?.jobs?.length
    : undefined

  const totalJobs = hasFilters
    ? validJobs.length > 0
      ? validJobs.length
      : (cachedUnfilteredCount ?? 0)
    : validJobs.length

  const availableTypes = useMemo(() => {
    const types = new Set<string>()
    for (const job of validJobs) {
      if (job.type) types.add(job.type)
    }
    if (filters.type) types.add(filters.type)
    return Array.from(types).sort((a, b) => a.localeCompare(b))
  }, [validJobs, filters.type])

  const resetFilters = () => setFilters(EMPTY_FILTERS)
  const isJobsLoading = healthQuery.isPending || (workerHealthy && jobsQuery.isPending)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Worker"
        description="Monitor background jobs — downloads, conversions, and utility tasks — running on the worker server."
      />

      <WorkerHealthCard />

      <section
        aria-label="Jobs"
        className="overflow-hidden rounded-[4px] border border-border bg-card shadow-xs"
      >
        <div className="flex flex-col gap-3 border-b border-separator bg-secondary/40 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
          <h2 className="flex shrink-0 items-center gap-2 pt-1 text-[15px] font-semibold tracking-tight text-foreground">
            Jobs
            {workerHealthy && !jobsQuery.isPending && !jobsQuery.isError && (
              <Badge variant="secondary" className="tabular-nums" aria-label={`${validJobs.length} jobs`}>
                {validJobs.length}
              </Badge>
            )}
          </h2>
          <JobsToolbar
            filters={filters}
            onFiltersChange={setFilters}
            onResetFilters={resetFilters}
            availableTypes={availableTypes}
            totalJobs={isJobsLoading || !workerHealthy ? 0 : totalJobs}
          />
        </div>
        <JobsTable
          jobs={validJobs}
          filters={filters}
          isPending={isJobsLoading}
          isError={workerHealthy && jobsQuery.isError}
          error={jobsQuery.error}
          workerUnavailable={!healthQuery.isPending && !workerHealthy}
          onRetry={() => void jobsQuery.refetch()}
          onViewJob={setSelectedJobId}
          onResetFilters={resetFilters}
        />
      </section>

      <JobDetailDialog
        jobId={selectedJobId}
        onOpenChange={(open) => !open && setSelectedJobId(null)}
      />
    </div>
  )
}
