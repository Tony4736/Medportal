import React from "react";
import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center">
      <div className="text-center">
        <p className="text-7xl font-bold text-gray-800">404</p>
        <p className="text-xl text-gray-400 mt-3">Page not found</p>
        <p className="text-sm text-gray-600 mt-2 mb-6">
          The page you're looking for doesn't exist or you don't have access.
        </p>
        <Link
          to="/"
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500
                     text-white text-sm font-medium rounded-lg transition-colors"
        >
          ← Back to Dashboard
        </Link>
      </div>
    </div>
  );
}
