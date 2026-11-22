package com.example.run

import android.app.Service

class TrackingService : Service() {
    override fun onCreate() {
        startForeground(1, buildNotification())
    }
}
