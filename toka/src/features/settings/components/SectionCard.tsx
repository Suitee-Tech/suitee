import React from "react";
import { motion } from "framer-motion";

export function SectionCard({ 
  title, 
  subtitle, 
  children, 
  delay = 0, 
  actions 
}: { 
  title: string; 
  subtitle?: string; 
  children: React.ReactNode; 
  delay?: number; 
  actions?: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay }}
      className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden"
    >
      <div className="px-6 py-5 border-b border-border flex items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-foreground tracking-tight">{title}</h3>
          {subtitle && <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>}
        </div>
        {actions && <div className="flex-shrink-0">{actions}</div>}
      </div>
      <div className="p-6">
        {children}
      </div>
    </motion.div>
  );
}
