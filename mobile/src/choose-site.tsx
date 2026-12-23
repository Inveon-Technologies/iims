import { useState } from "react";
import { KeyboardAvoidingView, StyleSheet, Text, TextInput } from "react-native";
import { colors } from "./colors";
import { Button, Message } from "./parts";
import { siteFrom } from "./site";

/** Only in test versions, which are built before the site has its address. */
export function ChooseSite({ allowHttp, onChoose }: { allowHttp: boolean; onChoose: (site: string) => void }) {
  const [typed, setTyped] = useState("");
  const [isWrong, setIsWrong] = useState(false);
  const choose = () => {
    const site = siteFrom(typed, allowHttp);
    setIsWrong(!site);
    if (site) onChoose(site);
  };
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.fill}>
      <Message title="Test version" text="Type the address of your Inveon LMS site, such as lms.example.com.">
        <TextInput
          accessibilityLabel="Site address" value={typed} onChangeText={setTyped} onSubmitEditing={choose}
          autoCapitalize="none" autoCorrect={false} keyboardType="url" returnKeyType="go" style={styles.input}
        />
        {isWrong && <Text accessibilityRole="alert" style={styles.wrong}>This is not a full address.</Text>}
        <Button onPress={choose}>Open</Button>
      </Message>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  input: { minHeight: 50, borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 14, fontSize: 17, backgroundColor: "white", color: colors.text },
  wrong: { color: colors.error, fontSize: 15 },
});
