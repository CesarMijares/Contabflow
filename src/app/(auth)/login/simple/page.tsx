import { redirect } from 'next/navigation';

/** Era una maqueta sin función: quien llegue aquí va al login real. */
export default function SimpleLoginPage() {
  redirect('/login');
}
