import { RouterProvider } from "react-router";
import { Toaster } from "sonner";
import { router } from "./routes";
import { ThemeProvider } from "./context/ThemeContext";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ReactQueryProvider } from "../lib/reactQuery";

export default function App() {
 return (
 <ErrorBoundary variant="page">
 <ReactQueryProvider>
 <ThemeProvider>
 <RouterProvider router={router} />
 </ThemeProvider>
 </ReactQueryProvider>
 <Toaster position="bottom-right" richColors closeButton />
 </ErrorBoundary>
 );
}
