import { Outlet } from "react-router-dom";

import { AdminSidebar } from "@/widgets/admin-sidebar";
import { AppHeader } from "@/widgets/app-header";

export function AppShell() {
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-page">
      <AppHeader />

      <div className="mx-auto flex min-h-0 w-full max-w-[1920px] flex-1 items-stretch gap-9 px-8 pt-6 pb-6">
        <AdminSidebar />
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
