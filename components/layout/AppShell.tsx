"use client";

import { usePathname } from "next/navigation";
import { AdInvestmentsProvider } from "@/lib/contexts/AdInvestmentsContext";
import { MetaSpendProvider } from "@/lib/contexts/MetaSpendContext";
import { PeriodProvider } from "@/lib/contexts/PeriodContext";
import { GoalsProvider } from "@/lib/contexts/GoalsContext";
import { LeadsProvider } from "@/lib/contexts/LeadsContext";
import { TasksProvider } from "@/lib/contexts/TasksContext";
import { TeamProvider } from "@/lib/contexts/TeamContext";
import { TaskNotifier } from "@/components/tasks/TaskNotifier";
import { LeadTransferNotifier } from "@/components/lead/LeadTransferNotifier";
import { WebphoneWidget } from "@/components/api4com/WebphoneWidget";
import { MobileBottomNav, Sidebar } from "./Sidebar";

const NO_CHROME_PATHS = ["/login"];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const noChrome = NO_CHROME_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));

  if (noChrome) {
    return <>{children}</>;
  }

  return (
    <LeadsProvider>
      <GoalsProvider>
        <TeamProvider>
          <TasksProvider>
            <AdInvestmentsProvider>
              <MetaSpendProvider>
               <PeriodProvider>
                <Sidebar />
                <div className="flex h-screen flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0 md:pl-16">
                  {children}
                </div>
                <MobileBottomNav />
                <TaskNotifier />
                <LeadTransferNotifier />
                <WebphoneWidget />
               </PeriodProvider>
              </MetaSpendProvider>
            </AdInvestmentsProvider>
          </TasksProvider>
        </TeamProvider>
      </GoalsProvider>
    </LeadsProvider>
  );
}
