import { redirect } from 'next/navigation';

export default function RootPage() {
  // This is the main entry point of the app.
  // We redirect to the login page. The AuthGuard will handle redirects
  // for authenticated users to the dashboard.
  redirect('/login');
}
