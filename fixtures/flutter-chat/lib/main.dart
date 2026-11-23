import 'package:flutter/material.dart';
import 'package:google_generative_ai/google_generative_ai.dart';
import 'package:image_picker/image_picker.dart';
import 'package:sign_in_with_apple/sign_in_with_apple.dart';

class StoryScreen extends StatelessWidget {
  final model = GenerativeModel(model: 'gemini-2.5-flash', apiKey: apiKey);

  Future<void> pickPhoto() async {
    final photo = await ImagePicker().pickImage(source: ImageSource.camera);
  }

  Future<void> signIn() async {
    await SignInWithApple.getAppleIDCredential(scopes: [AppleIDAuthorizationScopes.email]);
  }

  Widget consent() => const Text('Your photo and prompt are sent to Google Gemini (AI) to write the story. Do you agree?');

  Widget report() => TextButton(onPressed: flag, child: const Text('Report this response'));

  Future<void> deleteAccount() async => api.deleteAccount();
}
