import { RouterProvider } from "react-router";
import { Toaster } from "sonner";
import { router } from "./routes";
import { CRMProvider } from "./context/CRMContext";
import { LeadsProvider } from "./context/LeadsContext";
import { PropertiesProvider } from "./context/PropertiesContext";
import { DealsProvider } from "./context/DealsContext";
import { ThemeProvider } from "./context/ThemeContext";
import { FocusModeProvider } from "./context/FocusModeContext";
import { ViewPreferencesProvider } from "./context/ViewPreferencesContext";
import { AuthProvider } from "./context/AuthContext";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { PermissionsProvider } from "../lib/permissions/PermissionsContext";
import { ReactQueryProvider } from "../lib/reactQuery";

export default function App() {
 return (
 <ErrorBoundary variant="page">
 <AuthProvider>
 <PermissionsProvider>
 <ReactQueryProvider>
 <ThemeProvider>
 <FocusModeProvider>
 <ViewPreferencesProvider>
 <LeadsProvider>
 <PropertiesProvider>
 <DealsProvider>
 <CRMProvider>
 <RouterProvider router={router} />
 </CRMProvider>
 </DealsProvider>
 </PropertiesProvider>
 </LeadsProvider>
 </ViewPreferencesProvider>
 </FocusModeProvider>
 </ThemeProvider>
 </ReactQueryProvider>
 </PermissionsProvider>
 </AuthProvider>
 <Toaster position="bottom-right" richColors closeButton />
 </ErrorBoundary>
 );
}
