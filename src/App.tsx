import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AppLayout } from "@/components/layout/AppLayout";
import { SupervisorUnlock } from "@/components/SupervisorUnlock";
import { AssistantChatWidget } from "@/components/chat/AssistantChatWidget";
import { ActiveProjectProvider } from "@/contexts/ActiveProjectContext";

// Lazy-load pages for code-splitting (smaller initial bundle)
const Auth = lazy(() => import("@/pages/Auth"));
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const Clients = lazy(() => import("@/pages/Clients"));
const Projects = lazy(() => import("@/pages/Projects"));
const Nesting = lazy(() => import("@/pages/Nesting"));
const Reports = lazy(() => import("@/pages/Reports"));
const MaterialInventory = lazy(() => import("@/pages/MaterialInventory"));
const Slabs = lazy(() => import("@/pages/Slabs"));
const OffCuts = lazy(() => import("@/pages/OffCuts"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const Settings = lazy(() => import("@/pages/Settings"));
const ProfileSettings = lazy(() => import("@/pages/ProfileSettings"));

const queryClient = new QueryClient();

const PlaceholderPage = ({ title }: { title: string }) => (
  <div className="flex flex-col items-center justify-center min-h-[60vh] text-center">
    <h1 className="text-2xl font-bold text-foreground mb-2">{title}</h1>
    <p className="text-muted-foreground">This page will be implemented in the next phase.</p>
  </div>
);

function AppRoutes() {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  // Redirect authenticated users away from auth page (pathname is relative to basename)
  if (!isLoading && user && location.pathname === "/auth") {
    return <Navigate to="/" replace />;
  }

  return (
    <Suspense
      fallback={
        <div className="flex min-h-[60vh] items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      }
    >
      <Routes>
        <Route path="/auth" element={<Auth />} />
      
      {/* Protected Routes with Layout */}
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <AppLayout>
              <Dashboard />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/clients"
        element={
          <ProtectedRoute>
            <AppLayout>
              <Clients />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects"
        element={
          <ProtectedRoute>
            <AppLayout>
              <Projects />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/inventory/materials"
        element={
          <ProtectedRoute>
            <AppLayout>
              <MaterialInventory />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/inventory/slabs"
        element={
          <ProtectedRoute>
            <AppLayout>
              <Slabs />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/inventory/offcuts"
        element={
          <ProtectedRoute>
            <AppLayout>
              <OffCuts />
            </AppLayout>
          </ProtectedRoute>
        }
      />
        <Route
          path="/optimizer"
          element={
            <ProtectedRoute>
              <AppLayout>
                <Nesting />
              </AppLayout>
            </ProtectedRoute>
          }
        />
      <Route
        path="/reports"
        element={
          <ProtectedRoute>
            <AppLayout>
              <Reports />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedRoute requiredRoles={['admin', 'manager']}>
            <AppLayout>
              <Settings />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/profile"
        element={
          <ProtectedRoute>
            <AppLayout>
              <ProfileSettings />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      
      {/* Catch-all */}
      <Route path="*" element={<NotFound />} />
    </Routes>
    </Suspense>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider defaultTheme="dark">
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter
          basename="/optim8"
          future={{
            v7_startTransition: true,
            v7_relativeSplatPath: true,
          }}
        >
          <ActiveProjectProvider>
            <AuthProvider>
              <SupervisorUnlock />
              <AppRoutes />
              <AssistantChatWidget />
            </AuthProvider>
          </ActiveProjectProvider>
        </BrowserRouter>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
