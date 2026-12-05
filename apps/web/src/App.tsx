import { createBrowserRouter, Navigate, RouterProvider, useRouteError } from 'react-router';
import { ConflictsScreen } from '@/features/conflicts/ConflictsScreen';
import { MapScreen } from '@/features/map/MapScreen';
import { ChannelPlaceholder } from '@/features/report/ChannelPlaceholder';
import { MyReportsScreen } from '@/features/report/MyReportsScreen';
import { ReportConfirm } from '@/features/report/ReportConfirm';
import { ReportScreen } from '@/features/report/ReportScreen';
import { SettingsScreen } from '@/features/settings/SettingsScreen';
import { StaffScreen } from '@/features/staff/StaffScreen';
import { VolunteerScreen } from '@/features/volunteer/VolunteerScreen';
import { ErrorScreen } from '@/ui/ErrorBoundary';
import { ResidentLayout, VolunteerLayout } from '@/ui/Layouts';

function RouteError() {
  console.error(useRouteError());
  return <ErrorScreen />;
}

/**
 * Routes (PLAN.md §3): `/` resident, `/wolontariusz` volunteer, `/sztab` staff.
 * M4 replaces the `/kanaly/*` placeholders with the real channel screens.
 */
const router = createBrowserRouter([
  {
    path: '/',
    element: <ResidentLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <MapScreen /> },
      { path: 'zglos', element: <ReportScreen /> },
      { path: 'zglos/:category', element: <ReportConfirm /> },
      { path: 'moje', element: <MyReportsScreen /> },
      { path: 'ustawienia', element: <SettingsScreen /> },
      { path: 'konflikty', element: <ConflictsScreen /> },
      { path: 'kanaly/sms/:reportId', element: <ChannelPlaceholder channel="sms" /> },
      { path: 'kanaly/qr', element: <ChannelPlaceholder channel="qr" /> },
    ],
  },
  {
    path: '/wolontariusz',
    element: <VolunteerLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <VolunteerScreen /> },
      { path: 'mapa', element: <MapScreen onSite /> },
      { path: 'ustawienia', element: <SettingsScreen volunteer /> },
      { path: 'konflikty', element: <ConflictsScreen /> },
    ],
  },
  { path: '/sztab/*', element: <StaffScreen />, errorElement: <RouteError /> },
  { path: '*', element: <Navigate to="/" replace /> },
]);

export function App() {
  return <RouterProvider router={router} />;
}
