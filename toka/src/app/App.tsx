import { RouterProvider } from "react-router";
import { Toaster } from "../shared/ui/sonner";
import { router } from "./routes";
import { ThemeProvider } from "./context/ThemeContext";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ReactQueryProvider } from "../lib/reactQuery";

export default function App() {
 return (
 <ErrorBoundary variant="page">
 <ReactQueryProvider>
 {/* O Toaster vive DENTRO do ThemeProvider: ele decide claro/escuro pelo
     `resolvedMode` do tema da aplicação — fora daqui leria o contexto default
     e os toasts ficariam claros no modo noturno. */}
 <ThemeProvider>
 <RouterProvider router={router} />
        {/* Posição top-right evita sobrepor rodapé de modais/drawers, FAB da Suitee IA e compositor de /mensagens */}
        <Toaster
          position="top-right"
          richColors
          closeButton
          offset={{ top: 72, right: 24 }}
          mobileOffset={{ top: "calc(env(safe-area-inset-top) + 64px)", right: 12, left: 12 }}
        />
 </ThemeProvider>
 </ReactQueryProvider>
 </ErrorBoundary>
 );
}
