plugins {
    alias(libs.plugins.android.application)
}

android {
    defaultConfig {
        applicationId = "com.example.music"
        minSdk = libs.versions.minSdk.get().toInt()
        targetSdk = libs.versions.targetSdk.get().toInt()
        versionName = "1.0"
    }
}

dependencies {
    implementation(libs.billing.ktx)
    implementation(libs.play.services.ads)
}
