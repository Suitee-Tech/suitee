import { RouterProvider } from "react-router";
import { router } from "./routes";
import { CRMProvider } from "./context/CRMContext";
import { LeadsProvider } from "./context/LeadsContext";
import { ThemeProvider } from "./context/ThemeContext";
import { FocusModeProvider } from "./context/FocusModeContext";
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
 <LeadsProvider>
 <CRMProvider>
 <RouterProvider router={router} />
 </CRMProvider>
 </LeadsProvider>
 </FocusModeProvider>
 </ThemeProvider>
 </ReactQueryProvider>
 </PermissionsProvider>
 </AuthProvider>
 </ErrorBoundary>
 );
}
