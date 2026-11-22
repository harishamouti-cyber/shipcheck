package com.example.music
class SyncService : android.app.Service() {
    override fun onCreate() { startForeground(2, notification) }
}
