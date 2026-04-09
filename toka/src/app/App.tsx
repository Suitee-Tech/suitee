import { RouterProvider } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { router } from "./routes";
import { CRMProvider } from "./context/CRMContext";
import { ThemeProvider } from "./context/ThemeContext";
import { FocusModeProvider } from "./context/FocusModeContext";
import { AuthProvider } from "./context/AuthContext";
import { ErrorBoundary } from "./components/ErrorBoundary";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

export default function App() {
 return (
 <ErrorBoundary variant="page">
 <QueryClientProvider client={queryClient}>
 <AuthProvider>
 <ThemeProvider>
 <FocusModeProvider>
 <CRMProvider>
 <RouterProvider router={router} />
 </CRMProvider>
 </FocusModeProvider>
 </ThemeProvider>
 </AuthProvider>
 </QueryClientProvider>
 </ErrorBoundary>
 );
}