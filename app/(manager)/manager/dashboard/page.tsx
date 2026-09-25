import { KPICards } from '@/components/dashboard/kpi-cards'
import { DashboardAttention } from '@/components/dashboard/dashboard-attention'
import { DashboardHero } from '@/components/dashboard/dashboard-hero'
import { DashboardToolbar } from '@/components/dashboard/dashboard-toolbar'
import { SectionHeading } from '@/components/dashboard/section-heading'
import { TasksList } from '@/components/dashboard/tasks-list'
import { NotificationLogPanel } from '@/components/dashboard/notification-log-panel'
import { AuditLogPanel } from '@/components/dashboard/audit-log-panel'
import { GuestRulesPanel } from '@/components/dashboard/guest-rules-panel'
import { GuestPortalSettingsPanel } from '@/components/dashboard/guest-portal-settings-panel'
import { GuestRequestsPanel } from '@/components/dashboard/guest-requests-panel'
import { GuestFeedbackPanel } from '@/components/dashboard/guest-feedback-panel'
import { ManagerNotificationSummary } from '@/components/dashboard/manager-notification-summary'
import { OpsInboxPanel } from '@/components/dashboard/ops-inbox-panel'
import { LivePageTabShell } from '@/components/dashboard/live-page-tab-shell'
import { loadHotelGuestRequests } from '@/lib/data/guest-portal'
import { loadHotelGuestFeedback } from '@/lib/data/guest-feedback'
import { loadOpsInbox } from '@/lib/data/ops-inbox'
import { ComplaintsOverviewLive } from '@/components/complaints/complaints-overview-live'
import { fetchHotelComplaints } from '@/lib/data/complaints'
import { getDashboardData } from '@/lib/data/dashboard'
import { getHousekeepingTasks } from '@/lib/data/housekeeping'
import { countOverdueTasks } from '@/lib/housekeeping/task-view'
import { countLowStockForHotel } from '@/lib/data/inventory'
import { getNotificationLog } from '@/lib/data/notification-log'
import { getAuditLog } from '@/lib/data/audit-log'
import { FrontDeskOpsSection } from '@/components/dashboard/front-desk-ops-section'
import { RoleWayfindingPanel } from '@/components/dashboard/role-wayfinding-panel'
import { parseOpsDate } from '@/lib/dates/ops-date'
import { loadFrontDeskOpsContext } from '@/lib/data/load-front-desk-ops'
import { computeBookingsSparkline, computeTodayOperations } from '@/lib/data/overview'
import { getOccupancyToday } from '@/lib/data/occupancy'
import { tryCreateAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { getRecentNightAudits } from '@/app/actions/night-audit'
import {
  getPeriodAudits,
  isCurrentMonthAuditClosed,
  isCurrentYearAuditClosed,
} from '@/app/actions/period-audit'
import { PeriodAuditsSection } from '@/components/dashboard/period-audits-section'
import { getManagerTabBadges } from '@/lib/data/staff-alerts'
import { OpsCalendarPanel } from '@/components/dashboard/ops-calendar-panel'
import { loadOpsCalendarEvents, opsCalendarWeekRange } from '@/lib/data/ops-calendar'
import { todayISO } from '@/lib/stays/helpers'

const MANAGER_HASH_TO_TAB: Record<string, string> = {
  'ops-inbox': 'overview',
  'guest-feedback': 'guest-reviews',
  'guest-reviews': 'guest-reviews',
  'guest-requests': 'requests',
  requests: 'requests',
  'night-audit': 'night-audit',
  'audit-log': 'activity',
  'sms-log': 'activity',
}

export default async function ManagerDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ opsDate?: string }>
}) {
  const { opsDate: opsDateParam } = await searchParams
  const frontDesk = await loadFrontDeskOpsContext(opsDateParam)
  const opsDate = frontDesk?.opsDate ?? parseOpsDate(opsDateParam)

  const [complaints, { metrics, reservations, hotelId }, tasks, notificationLog, auditLog, nightAudits, monthlyAudits, yearlyAudits, monthClosed, yearClosed] =
    await Promise.all([
      fetchHotelComplaints(),
      getDashboardData(),
      getHousekeepingTasks(),
      getNotificationLog(50),
      getAuditLog(50),
      getRecentNightAudits(),
      getPeriodAudits('monthly'),
      getPeriodAudits('yearly'),
      isCurrentMonthAuditClosed(),
      isCurrentYearAuditClosed(),
    ])

  const supabase = await createClient()
  const occupancyToday = hotelId ? await getOccupancyToday(supabase, hotelId) : undefined
  const todayOps =
    frontDesk?.ops ??
    ({
      ...computeTodayOperations(reservations),
      dirtyRooms: 0,
      guestRequests: 0,
      unreadMessages: 0,
      prepaidArrivals: 0,
      vacantRooms: 0,
      maintenanceRooms: 0,
    } as const)
  const bookingsSparkline = computeBookingsSparkline(reservations)
  const overdueTasks = countOverdueTasks(tasks.filter((t) => t.status !== 'done'))
  const lowStockCount = hotelId ? await countLowStockForHotel(hotelId) : 0

  let propertyName = 'Property'
  let guestRequests: Awaited<ReturnType<typeof loadHotelGuestRequests>> = []
  let opsInbox: Awaited<ReturnType<typeof loadOpsInbox>> = []
  let smsPrefs: Record<string, boolean> | null = null
  let emailPrefs: Record<string, boolean> | null = null
  let guestFeedback: Awaited<ReturnType<typeof loadHotelGuestFeedback>> | null = null
  let opsCalendarEvents: Awaited<ReturnType<typeof loadOpsCalendarEvents>> = []
  if (hotelId) {
    try {
      const { fromIso, toIso } = opsCalendarWeekRange()
      const admin = tryCreateAdminClient()
      const [{ data: hotel }, requests, inbox, feedback, hotelPrefs, calendarEvents] =
        await Promise.all([
          admin
            ? admin.from('hotels').select('name').eq('id', hotelId).maybeSingle()
            : Promise.resolve({ data: null }),
          loadHotelGuestRequests(hotelId),
          loadOpsInbox(hotelId),
          loadHotelGuestFeedback(hotelId),
          admin
            ? admin
                .from('hotels')
                .select('notification_sms_prefs, notification_email_prefs')
                .eq('id', hotelId)
                .maybeSingle()
            : Promise.resolve({ data: null }),
          loadOpsCalendarEvents(hotelId, fromIso, toIso),
        ])
      propertyName = hotel?.name ?? propertyName
      guestRequests = requests
      opsInbox = inbox
      guestFeedback = feedback
      opsCalendarEvents = calendarEvents
      smsPrefs = (hotelPrefs.data?.notification_sms_prefs as Record<string, boolean>) ?? null
      emailPrefs = (hotelPrefs.data?.notification_email_prefs as Record<string, boolean>) ?? null
    } catch (err) {
      console.error('[manager dashboard] hotel context load failed:', err)
    }
  }

  const tabBadges = await getManagerTabBadges()
  const businessDate = todayISO()
  const todayClosed = nightAudits.some((a) => a.business_date === businessDate)

  return (
    <div className="page-shell page-shell--dashboard pb-10">
      <DashboardHero>
        <DashboardToolbar
          title="Manager dashboard"
          eyebrow="Operations"
          occupancy={occupancyToday}
          today={todayOps}
          opsDate={opsDate}
        />
        <DashboardAttention
          today={todayOps}
          metrics={metrics}
          overdueTasks={overdueTasks}
          lowStockCount={lowStockCount}
          reservationsHref="/manager/reservations"
          billingHref="/manager/reservations"
          inventoryHref="/manager/inventory"
        />
      </DashboardHero>

      <div className="page-content-stack page-shell--after-hero">
        <RoleWayfindingPanel role="manager" />
        <section className="dashboard-section dashboard-section--compact">
          <FrontDeskOpsSection
            routePrefix="/manager"
            opsDateParam={opsDateParam}
            initialContext={frontDesk}
          />
        </section>
      <LivePageTabShell
          hashToTab={MANAGER_HASH_TO_TAB}
          defaultTab="overview"
          tabs={[
            { id: 'overview', label: 'Overview', badge: tabBadges.overview },
            { id: 'requests', label: 'Requests', badge: tabBadges.requests },
            { id: 'guest-portal', label: 'Guest portal' },
            { id: 'guest-reviews', label: 'Guest reviews' },
            {
              id: 'night-audit',
              label: 'Audits',
              badge: todayClosed && monthClosed && yearClosed ? undefined : 1,
            },
            { id: 'activity', label: 'Activity' },
          ]}
          panels={{
            overview: (
              <>
                <section className="dashboard-section space-y-3">
                  <SectionHeading title="Property snapshot" description="Rates, bookings, and balances" />
                  <KPICards metrics={metrics} showRevenue={false} bookingsSparkline={bookingsSparkline} />
                </section>

                <OpsInboxPanel items={opsInbox} />

                <OpsCalendarPanel events={opsCalendarEvents} canManage />

                <div className="dashboard-split-grid">
                  <section className="dashboard-section space-y-4">
                    <SectionHeading title="Complaints" description="Open and in-progress issues" />
                    <ComplaintsOverviewLive initialComplaints={complaints} limit={5} />
                  </section>

                  <section className="dashboard-section space-y-4">
                    <SectionHeading title="Tasks" description="Housekeeping and maintenance" />
                    <TasksList tasks={tasks} />
                  </section>
                </div>
              </>
            ),
            requests: hotelId ? (
              <section className="dashboard-section scroll-mt-24">
                <GuestRequestsPanel
                  hotelId={hotelId}
                  initialRequests={guestRequests}
                  reservationsHrefBase="/manager/reservations"
                />
              </section>
            ) : (
              <p className="text-sm text-muted-foreground">No property linked to this account.</p>
            ),
            'guest-portal': hotelId ? (
              <>
                <ManagerNotificationSummary smsPrefs={smsPrefs} emailPrefs={emailPrefs} />
                <GuestPortalSettingsPanel
                  hotelId={hotelId}
                  propertyName={propertyName}
                />
                <GuestRulesPanel hotelId={hotelId} propertyName={propertyName} />
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No property linked to this account.</p>
            ),
            'guest-reviews': guestFeedback ? (
              <section id="guest-reviews" className="dashboard-section scroll-mt-24">
                <SectionHeading title="Guest reviews" description="Feedback from the guest portal" />
                <GuestFeedbackPanel summary={guestFeedback} />
              </section>
            ) : (
              <p className="text-sm text-muted-foreground">No guest feedback yet.</p>
            ),
            'night-audit': (
              <section id="night-audit" className="dashboard-section scroll-mt-24">
                <SectionHeading
                  title="Period audits"
                  description="Night, monthly, and yearly closes for operational and revenue snapshots"
                />
                <PeriodAuditsSection
                  nightAudits={nightAudits}
                  monthlyAudits={monthlyAudits}
                  yearlyAudits={yearlyAudits}
                  todayClosed={todayClosed}
                  monthClosed={monthClosed}
                  yearClosed={yearClosed}
                />
              </section>
            ),
            activity: (
              <div className="dashboard-split-grid">
                <AuditLogPanel entries={auditLog} />
                <NotificationLogPanel entries={notificationLog} />
              </div>
            ),
        }}
      />
      </div>
    </div>
  )
}
