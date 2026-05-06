import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AppLayout } from "@/components/layout/AppLayout";
import { SupervisorUnlock } from "@/components/SupervisorUnlock";
import Auth from "@/pages/Auth";
import Dashboard from "@/pages/Dashboard";
import Nesting from "@/pages/Nesting";
import Slabs from "@/pages/Slabs";
import OffCuts from "@/pages/OffCuts";
import NotFound from "@/pages/NotFound";
import Settings from "@/pages/Settings";

const queryClient = new QueryClient();

// Placeholder pages - to be implemented
const PlaceholderPage = ({ title }: { title: string }) => (
  <div className="flex flex-col items-center justify-center min-h-[60vh] text-center">
    <h1 className="text-2xl font-bold text-foreground mb-2">{title}</h1>
    <p className="text-muted-foreground">This page will be implemented in the next phase.</p>
  </div>
);

const ClientsPage = () => <PlaceholderPage title="Clients" />;
const ProjectsPage = () => <PlaceholderPage title="Projects" />;
const ReportsPage = () => <PlaceholderPage title="Reports" />;

function AppRoutes() {
  const { user, isLoading } = useAuth();

  // Redirect authenticated users away from auth page
  if (!isLoading && user && window.location.pathname === '/auth') {
    return <Navigate to="/" replace />;
  }

  return (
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
              <ClientsPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects"
        element={
          <ProtectedRoute>
            <AppLayout>
              <ProjectsPage />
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
              <ReportsPage />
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
      
      {/* Catch-all */}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider defaultTheme="dark">
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter
          future={{
            v7_startTransition: true,
            v7_relativeSplatPath: true,
          }}
        >
          <AuthProvider>
            <SupervisorUnlock />
            <AppRoutes />
          </AuthProvider>
        </BrowserRouter>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
