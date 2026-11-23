package com.example.tales

import androidx.camera.lifecycle.ProcessCameraProvider
import com.google.ai.client.generativeai.GenerativeModel

class StoryActivity : AppCompatActivity() {
    private val model = GenerativeModel(modelName = "gemini-2.5-flash", apiKey = BuildConfig.GEMINI_KEY)

    suspend fun storyFor(photo: Bitmap): String? {
        ProcessCameraProvider.getInstance(this)
        return model.generateContent(content { image(photo); text("Write a bedtime story about this photo") }).text
    }

    fun onReportClicked(storyId: String) {
        reportContent(storyId, reason = "offensive")
    }
}
