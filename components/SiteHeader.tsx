import Link from "next/link";
import { logout } from "@/app/actions/auth";
import { getCurrentUser } from "@/lib/session";

/** wide: the full-width app bar used by the calendar. */
export default async function SiteHeader({ wide = false }: { wide?: boolean }) {
  const user = await getCurrentUser();

  return (
    <header className={wide ? "app-header" : undefined}>
      <div className={wide ? "wrap-app" : "wrap"}>
        <Link href="/" className={user ? "logo logged-in" : "logo"} aria-label="Selfwind Planner home">
          <span className="logo-mark" aria-hidden="true"></span>
          <span className="logo-text">Selfwind Planner</span>
        </Link>
        <nav className="nav">
          <span className="badge">In development</span>
          {user ? (
            <>
              <Link href="/planner" className="nav-link">
                Planner
              </Link>
              <Link href="/progress" className="nav-link">
                Progress
              </Link>
              <Link href="/account" className="nav-link">
                Account
              </Link>
              <form action={logout}>
                <button className="btn btn-ghost nav-logout" type="submit">
                  Log out
                </button>
              </form>
            </>
          ) : (
            <>
              <Link href="/login" className="nav-link">
                Log in
              </Link>
              <Link href="/signup" className="btn btn-primary">
                Sign up
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
