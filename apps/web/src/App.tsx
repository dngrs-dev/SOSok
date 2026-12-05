import { createBrowserRouter, Navigate, RouterProvider, useRouteError } from 'react-router';
import { EterScreen } from '@/channels/EterScreen';
import { QrScreen } from '@/channels/QrScreen';
import { SmsScreen } from '@/channels/SmsScreen';
import { ConflictsScreen } from '@/features/conflicts/ConflictsScreen';
import { MapScreen } from '@/features/map/MapScreen';
import { MyReportsScreen } from '@/features/report/MyReportsScreen';
import { ReportConfirm } from '@/features/report/ReportConfirm';
import { ReportScreen } from '@/features/report/ReportScreen';
import { SettingsScreen } from '@/features/settings/SettingsScreen';
import { StaffScreen } from '@/features/staff/StaffScreen';
import { VolunteerScreen } from '@/features/volunteer/VolunteerScreen';
import { ErrorScreen } from '@/ui/ErrorBoundary';
import { ResidentLayout, VolunteerLayout, type ScreenHandle } from '@/ui/Layouts';

function RouteError() {
  console.error(useRouteError());
  return <ErrorScreen />;
}

const screen = (title: string, back = false): { handle: ScreenHandle } => ({
  handle: { title, back },
});

/**
 * Routes (PLAN.md §3): `/` resident, `/wolontariusz` volunteer, `/sztab` staff.
 * `/kanaly/*`: SMS and QR channels (also under the volunteer layout).
 */
const router = createBrowserRouter([
  {
    path: '/',
    element: <ResidentLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <MapScreen />, ...screen('screen.map') },
      { path: 'zglos', element: <ReportScreen />, ...screen('screen.report') },
      {
        path: 'zglos/:category',
        element: <ReportConfirm />,
        ...screen('screen.reportConfirm', true),
      },
      { path: 'moje', element: <MyReportsScreen />, ...screen('screen.myReports') },
      { path: 'ustawienia', element: <SettingsScreen />, ...screen('screen.settings') },
      { path: 'konflikty', element: <ConflictsScreen />, ...screen('screen.conflicts', true) },
      { path: 'kanaly/sms/:reportId', element: <SmsScreen />, ...screen('screen.sms', true) },
      { path: 'kanaly/qr', element: <QrScreen />, ...screen('screen.qr', true) },
      { path: 'eter', element: <EterScreen />, ...screen('screen.eter', true) },
    ],
  },
  {
    path: '/wolontariusz',
    element: <VolunteerLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <VolunteerScreen />, ...screen('screen.tasks') },
      { path: 'mapa', element: <MapScreen onSite />, ...screen('screen.map') },
      { path: 'ustawienia', element: <SettingsScreen volunteer />, ...screen('screen.settings') },
      { path: 'konflikty', element: <ConflictsScreen />, ...screen('screen.conflicts', true) },
      { path: 'kanaly/qr', element: <QrScreen />, ...screen('screen.qr', true) },
      { path: 'eter', element: <EterScreen />, ...screen('screen.eter', true) },
    ],
  },
  { path: '/sztab/*', element: <StaffScreen />, errorElement: <RouteError /> },
  { path: '*', element: <Navigate to="/" replace /> },
]);

export function App() {
  return <RouterProvider router={router} />;
}
