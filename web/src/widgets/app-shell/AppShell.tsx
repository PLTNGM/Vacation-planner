import { Outlet } from "react-router-dom";

import { AdminSidebar } from "@/widgets/admin-sidebar";
import { AppHeader } from "@/widgets/app-header";

export function AppShell() {
  return (
    <div className="min-h-screen bg-page">
      <AppHeader />

      <div className="mx-auto flex w-full max-w-[1920px] items-start gap-9 px-8 pt-6 pb-10">
        <AdminSidebar />
        <main className="min-w-0 flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
