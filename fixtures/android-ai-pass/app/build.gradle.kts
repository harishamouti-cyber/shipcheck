plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.example.tales"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.example.tales"
        minSdk = 26
        targetSdk = 36
        versionCode = 4
        versionName = "1.4.0"
    }
}

dependencies {
    implementation("com.google.ai.client.generativeai:generativeai:0.9.0")
    implementation("androidx.camera:camera-camera2:1.4.0")
}
